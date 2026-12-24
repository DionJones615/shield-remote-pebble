// SPDX-License-Identifier: GPL-3.0-only
#include <pebble.h>
#include <stdlib.h>

// AppMessage action and result IDs are shared with src/pkjs/remote.js.
typedef enum {
  HELLO = -1, REFRESH = 0, PLAY_PAUSE, VOLUME_UP, VOLUME_DOWN, MUTE,
  TV_UP, TV_DOWN, TV_LEFT, TV_RIGHT, TV_OK, TV_BACK, TV_HOME, REWIND, FAST_FORWARD,
  TV_POWER,
  LAUNCH_FIRST = 101,
  OPEN_MORE = 200, OPEN_APPS, OPEN_TVS, UI_BACK,
  SELECT_TV_FIRST = 210
} Action;

typedef enum {
  CONFIGURED = 1, MISSING, ONLINE, ASLEEP, UNREACHABLE, ADB_DOWN, DENIED,
  INVALID, TIMEOUT, REJECTED
} Result;

typedef enum { REMOTE, MORE, APPS, TVS } Page;

typedef enum {
  ICON_UP, ICON_DOWN, ICON_LEFT, ICON_RIGHT, ICON_BACK, ICON_HOME, ICON_POWER, ICON_MUTE,
  ICON_PLAY_PAUSE, ICON_REWIND, ICON_FORWARD, ICON_VOL_UP, ICON_VOL_DOWN,
  ICON_MORE, ICON_TV, ICON_APPS, ICON_REFRESH, ICON_APP
} Icon;

typedef struct {
  GRect rect;
  Action action;
} Hit;

typedef struct {
  const char *label;
  Action action;
  Icon icon;
} Item;

#define SCREEN_W 200
#define SCREEN_H 228
#define HEADER_H 48
#define VIEWPORT_Y HEADER_H
#define VIEWPORT_H (SCREEN_H - HEADER_H)
#define MAX_HITS 16
#define QUEUE_SIZE 5
#define MENU_ROWS 3
#define MENU_ROW_H 56
#define MENU_ROW_GAP 4
#define MENU_TOP 4
#define MAX_APPS 12
#define MAX_ENABLED 8
#define MAX_LABEL_BYTES 20
#define MAX_TVS 8

// Fixed header: Back | TV name (TV picker) | Power.
#define BACK_X 0
#define BACK_Y 0
#define BACK_W 48
#define BACK_H HEADER_H
#define TITLE_X BACK_W
#define TITLE_W 104
#define POWER_X (TITLE_X + TITLE_W)
#define POWER_W (SCREEN_W - POWER_X)
#define POWER_Y 0
#define POWER_H HEADER_H

// Top stop content (below the fixed header): wheel band + Mute/Home bottom row.
#define WHEEL_CX 100
#define WHEEL_CY 66
#define WHEEL_OUTER 60
#define WHEEL_INNER 36
#define WHEEL_OK 29
#define DPAD_H (WHEEL_CY * 2)
#define MUTE_X 0
#define MUTE_Y DPAD_H
#define MUTE_W 100
#define MUTE_H (VIEWPORT_H - MUTE_Y)
#define HOME_X MUTE_W
#define HOME_Y MUTE_Y
#define HOME_W (SCREEN_W - HOME_X)
#define HOME_H MUTE_H

// Bottom stop, full bleed: left rows of 60 and a right volume rocker.
#define BOTTOM_STOP_Y VIEWPORT_H
#define REMOTE_CONTENT_H (BOTTOM_STOP_Y + VIEWPORT_H)
#define VOL_X 144
#define VOL_Y BOTTOM_STOP_Y
#define VOL_W (SCREEN_W - VOL_X)
#define VOL_H VIEWPORT_H
#define VOL_HALF (VOL_H / 2)
#define PLAY_X 0
#define PLAY_Y BOTTOM_STOP_Y
#define PLAY_W 144
#define PLAY_H 60
#define TRANSPORT_X 0
#define TRANSPORT_Y (PLAY_Y + PLAY_H)
#define TRANSPORT_W 144
#define TRANSPORT_H 60
#define MORE_X 0
#define MORE_Y (TRANSPORT_Y + TRANSPORT_H)
#define MORE_W 144
#define MORE_H 60
#define MENU_BACK_X 150
#define MENU_BACK_Y 4
#define MENU_BACK_SIZE 40

// Temporary notice shown instead of the old footer/status line.
#define NOTICE_W 184
#define NOTICE_H 44
#define NOTICE_X ((SCREEN_W - NOTICE_W) / 2)
#define NOTICE_Y ((VIEWPORT_H - NOTICE_H) / 2)
#define NOTICE_MS 2200
#define VOLUME_HOLD_MS 500
#define VOLUME_REPEAT_MS 300

static const Item MORE_ITEMS[] = {
  {"TVs", OPEN_TVS, ICON_TV}, {"Apps", OPEN_APPS, ICON_APPS},
  {"Refresh status", REFRESH, ICON_REFRESH},
};
static uint8_t app_ids[MAX_APPS] = {1, 2, 3};
static char app_labels[MAX_APPS][MAX_LABEL_BYTES + 1] = {"Kodi", "Netflix", "YouTube"};
static unsigned app_count = 3;
static uint8_t tv_ids[MAX_TVS];
static char tv_labels[MAX_TVS][MAX_LABEL_BYTES + 1];
static char tv_display[MAX_TVS][MAX_LABEL_BYTES + 4];
static unsigned tv_count;
static uint8_t active_tv;

static Window *window;
static Layer *content_layer;
static Page page;
static int selection;
static int remote_scroll;
static char foreground[41];
static bool bluetooth;
static Result connection;
static bool companion_ready;
static AppTimer *hello_timer;
static unsigned hello_attempts;
static AppTimer *command_timer;
static int32_t serial;
static int32_t pending_id;
static Action pending_action;
static Action queue[QUEUE_SIZE];
static unsigned queue_length;
static Hit hits[MAX_HITS];
static unsigned hit_count;
static bool touch_down;
static GPoint touch_start;
static int16_t touch_last_y;
static bool touch_moved;
static bool touch_dragging;
static AppTimer *notice_timer;
static bool notice_active;
static char notice[64];
static char displayed_status[64];
static AppTimer *volume_timer;
static Action volume_hold_action;

static void redraw(void) {
  layer_mark_dirty(window_get_root_layer(window));
  layer_mark_dirty(content_layer);
}
static void redraw_content(void) { layer_mark_dirty(content_layer); }
static void next_command(void);
static void choose(Action action);

static const char *connection_text(void) {
  if (!bluetooth) return "Phone disconnected";
  switch (connection) {
    case CONFIGURED: return "Checking TV Remote";
    case MISSING: return "Set TV IP in Pebble";
    case ONLINE: return "TV Remote ready";
    case ASLEEP: return "TV display off";
    case UNREACHABLE: return "TV Remote unreachable";
    case ADB_DOWN: return "TV ADB disconnected";
    case DENIED: return "Check LAN permission";
    case INVALID: return "Unexpected reply";
    case TIMEOUT: return "TV Remote timed out";
    case REJECTED: return "TV Remote error";
    default: return companion_ready ? "Checking TV Remote" : "Connecting to phone";
  }
}

static void notice_timeout(void *context) {
  notice_timer = NULL;
  if (!notice_active) return;
  notice_active = false;
  redraw_content();
}

static void notice_hide(void) {
  if (notice_timer) app_timer_cancel(notice_timer);
  notice_timer = NULL;
  if (!notice_active) return;
  notice_active = false;
  redraw_content();
}

static void notice_show(const char *text) {
  if (!text || !text[0]) return;
  snprintf(notice, sizeof(notice), "%s", text);
  notice_active = true;
  if (notice_timer) app_timer_cancel(notice_timer);
  notice_timer = app_timer_register(NOTICE_MS, notice_timeout, NULL);
  redraw_content();
}

static void set_feedback(const char *value) {
  notice_show(value);
}

static void sync_status_notice(void) {
  const char *current = connection_text();
  if (strcmp(current, displayed_status) == 0) return;
  snprintf(displayed_status, sizeof(displayed_status), "%s", current);
  notice_show(current);
}

static int tv_index(uint8_t id) {
  for (unsigned i = 0; i < tv_count; i++) if (tv_ids[i] == id) return (int)i;
  return -1;
}

static void format_tvs(void) {
  for (unsigned i = 0; i < tv_count; i++) {
    snprintf(tv_display[i], sizeof(tv_display[i]), "%s%.20s",
             tv_ids[i] == active_tv ? "* " : "", tv_labels[i]);
  }
}

static void sync_tv_selection(void) {
  format_tvs();
  if (page == TVS) {
    int index = tv_index(active_tv);
    selection = index < 0 ? 0 : index;
  }
}

static int view_scroll(void) { return page == REMOTE ? remote_scroll : 0; }

static int max_scroll(void) {
  int limit = REMOTE_CONTENT_H - VIEWPORT_H;
  return limit > 0 ? limit : 0;
}

static GRect local_rect(GRect rect) {
  rect.origin.y -= view_scroll();
  return rect;
}

static GRect screen_rect(GRect rect) {
  rect.origin.y += VIEWPORT_Y - view_scroll();
  return rect;
}

static bool rect_intersect(GRect a, GRect b, GRect *out) {
  int x0 = a.origin.x > b.origin.x ? a.origin.x : b.origin.x;
  int y0 = a.origin.y > b.origin.y ? a.origin.y : b.origin.y;
  int ax1 = a.origin.x + a.size.w;
  int ay1 = a.origin.y + a.size.h;
  int bx1 = b.origin.x + b.size.w;
  int by1 = b.origin.y + b.size.h;
  int x1 = ax1 < bx1 ? ax1 : bx1;
  int y1 = ay1 < by1 ? ay1 : by1;
  if (x1 <= x0 || y1 <= y0) return false;
  *out = GRect(x0, y0, x1 - x0, y1 - y0);
  return true;
}

static void add_hit(GRect content, Action action) {
  GRect clipped;
  GRect viewport = GRect(0, VIEWPORT_Y, SCREEN_W, VIEWPORT_H);
  if (!rect_intersect(screen_rect(content), viewport, &clipped)) return;
  if (hit_count >= MAX_HITS) return;
  hits[hit_count].rect = clipped;
  hits[hit_count].action = action;
  hit_count++;
}

static void text(GContext *ctx, const char *value, const char *font,
                 GRect rectangle, GColor color, GTextAlignment align) {
  graphics_context_set_text_color(ctx, color);
  graphics_draw_text(ctx, value, fonts_get_system_font(font), rectangle,
                     GTextOverflowModeTrailingEllipsis, align, NULL);
}

static void fill_poly(GContext *ctx, const GPoint *points, uint32_t count, GColor color) {
  graphics_context_set_fill_color(ctx, color);
  GPathInfo info = {.num_points = count, .points = (GPoint *)points};
  GPath *path = gpath_create(&info);
  if (path) {
    gpath_draw_filled(ctx, path);
    gpath_destroy(path);
  }
}

static void stroke_poly(GContext *ctx, const GPoint *points, uint32_t count,
                        int width, GColor color) {
  graphics_context_set_stroke_color(ctx, color);
  graphics_context_set_stroke_width(ctx, width);
  GPathInfo info = {.num_points = count, .points = (GPoint *)points};
  GPath *path = gpath_create(&info);
  if (path) {
    gpath_draw_outline_open(ctx, path);
    gpath_destroy(path);
  }
}

static void stroke_line(GContext *ctx, GPoint a, GPoint b, int width, GColor color) {
  graphics_context_set_stroke_color(ctx, color);
  graphics_context_set_stroke_width(ctx, width);
  graphics_draw_line(ctx, a, b);
}

static void fill_box(GContext *ctx, int x, int y, int w, int h, GColor color) {
  graphics_context_set_fill_color(ctx, color);
  graphics_fill_rect(ctx, GRect(x, y, w, h), 0, GCornerNone);
}

static void draw_icon(GContext *ctx, Icon icon, GPoint center, int size, GColor color) {
  int cx = center.x;
  int cy = center.y;
  int s = size;
  graphics_context_set_antialiased(ctx, true);
  switch (icon) {
    case ICON_UP: {
      GPoint p[] = {{cx, cy - s / 2}, {cx - s / 2, cy + s / 2}, {cx + s / 2, cy + s / 2}};
      fill_poly(ctx, p, 3, color);
      break;
    }
    case ICON_DOWN: {
      GPoint p[] = {{cx, cy + s / 2}, {cx - s / 2, cy - s / 2}, {cx + s / 2, cy - s / 2}};
      fill_poly(ctx, p, 3, color);
      break;
    }
    case ICON_LEFT: {
      GPoint p[] = {{cx - s / 2, cy}, {cx + s / 2, cy - s / 2}, {cx + s / 2, cy + s / 2}};
      fill_poly(ctx, p, 3, color);
      break;
    }
    case ICON_RIGHT: {
      GPoint p[] = {{cx + s / 2, cy}, {cx - s / 2, cy - s / 2}, {cx - s / 2, cy + s / 2}};
      fill_poly(ctx, p, 3, color);
      break;
    }
    case ICON_BACK: {
      int t = s / 6;
      if (t < 3) t = 3;
      GPoint path[] = {{cx + s / 3, cy - s / 3}, {cx + s / 3, cy + s / 10}, {cx - s / 3, cy + s / 10}};
      stroke_poly(ctx, path, 3, t, color);
      GPoint head[] = {{cx - s / 2, cy + s / 10}, {cx - s / 8, cy - s / 4}, {cx - s / 8, cy + s / 2}};
      fill_poly(ctx, head, 3, color);
      break;
    }
    case ICON_HOME: {
      GPoint roof[] = {{cx, cy - s / 2}, {cx + s / 2, cy}, {cx - s / 2, cy}};
      fill_poly(ctx, roof, 3, color);
      fill_box(ctx, cx - 2 * s / 5, cy, 4 * s / 5, s / 2, color);
      break;
    }
    case ICON_POWER: {
      graphics_context_set_stroke_color(ctx, color);
      graphics_context_set_stroke_width(ctx, 3);
      graphics_draw_arc(ctx, GRect(cx - s / 2, cy - s / 2, s, s), GOvalScaleModeFitCircle,
                        DEG_TO_TRIGANGLE(40), DEG_TO_TRIGANGLE(320));
      stroke_line(ctx, GPoint(cx, cy - s / 2), GPoint(cx, cy), 3, color);
      break;
    }
    case ICON_MUTE: {
      GPoint speaker[] = {
        {cx - s / 2, cy - s / 6}, {cx - s / 4, cy - s / 6}, {cx, cy - s / 2},
        {cx, cy + s / 2}, {cx - s / 4, cy + s / 6}, {cx - s / 2, cy + s / 6}
      };
      fill_poly(ctx, speaker, 6, color);
      int t = s / 8;
      if (t < 2) t = 2;
      stroke_line(ctx, GPoint(cx + s / 8, cy - s / 4), GPoint(cx + s / 2, cy + s / 4), t, color);
      stroke_line(ctx, GPoint(cx + s / 8, cy + s / 4), GPoint(cx + s / 2, cy - s / 4), t, color);
      break;
    }
    case ICON_PLAY_PAUSE: {
      GPoint play[] = {{cx - s / 2, cy - s / 2}, {cx - s / 10, cy}, {cx - s / 2, cy + s / 2}};
      fill_poly(ctx, play, 3, color);
      int bar = s / 6;
      if (bar < 2) bar = 2;
      fill_box(ctx, cx + s / 8, cy - s / 2, bar, s, color);
      fill_box(ctx, cx + s / 2 - bar, cy - s / 2, bar, s, color);
      break;
    }
    case ICON_REWIND: {
      int w = s * 2 / 5;
      int h = s * 4 / 5;
      int gap = s / 10;
      int left = cx - (2 * w + gap) / 2;
      GPoint a[] = {{left, cy}, {left + w, cy - h / 2}, {left + w, cy + h / 2}};
      GPoint b[] = {{left + w + gap, cy}, {left + 2 * w + gap, cy - h / 2}, {left + 2 * w + gap, cy + h / 2}};
      fill_poly(ctx, a, 3, color);
      fill_poly(ctx, b, 3, color);
      break;
    }
    case ICON_FORWARD: {
      int w = s * 2 / 5;
      int h = s * 4 / 5;
      int gap = s / 10;
      int right = cx + (2 * w + gap) / 2;
      GPoint a[] = {{right, cy}, {right - w, cy - h / 2}, {right - w, cy + h / 2}};
      GPoint b[] = {{right - w - gap, cy}, {right - 2 * w - gap, cy - h / 2}, {right - 2 * w - gap, cy + h / 2}};
      fill_poly(ctx, a, 3, color);
      fill_poly(ctx, b, 3, color);
      break;
    }
    case ICON_VOL_UP: {
      int t = s / 5;
      if (t < 3) t = 3;
      fill_box(ctx, cx - s / 2, cy - t / 2, s, t, color);
      fill_box(ctx, cx - t / 2, cy - s / 2, t, s, color);
      break;
    }
    case ICON_VOL_DOWN: {
      int t = s / 5;
      if (t < 3) t = 3;
      fill_box(ctx, cx - s / 2, cy - t / 2, s, t, color);
      break;
    }
    case ICON_MORE: {
      int t = s / 6;
      if (t < 3) t = 3;
      fill_box(ctx, cx - s / 2, cy - s / 3, s, t, color);
      fill_box(ctx, cx - s / 2, cy - t / 2, s, t, color);
      fill_box(ctx, cx - s / 2, cy + s / 3 - t, s, t, color);
      break;
    }
    case ICON_TV: {
      graphics_context_set_stroke_color(ctx, color);
      graphics_context_set_stroke_width(ctx, 3);
      graphics_draw_round_rect(ctx, GRect(cx - s / 2, cy - s / 2, s, s * 7 / 10), 3);
      int t = s / 10;
      if (t < 2) t = 2;
      fill_box(ctx, cx - s / 8, cy + s / 5, s / 4, t, color);
      fill_box(ctx, cx - s / 3, cy + s / 2 - t, s * 2 / 3, t, color);
      break;
    }
    case ICON_APPS: {
      int q = s * 2 / 5;
      int g = s / 8;
      fill_box(ctx, cx - q - g / 2, cy - q - g / 2, q, q, color);
      fill_box(ctx, cx + g / 2, cy - q - g / 2, q, q, color);
      fill_box(ctx, cx - q - g / 2, cy + g / 2, q, q, color);
      fill_box(ctx, cx + g / 2, cy + g / 2, q, q, color);
      break;
    }
    case ICON_REFRESH: {
      graphics_context_set_stroke_color(ctx, color);
      graphics_context_set_stroke_width(ctx, 3);
      graphics_draw_arc(ctx, GRect(cx - s / 2, cy - s / 2, s, s), GOvalScaleModeFitCircle,
                        DEG_TO_TRIGANGLE(40), DEG_TO_TRIGANGLE(320));
      GPoint head[] = {{cx + s / 2, cy - s / 4}, {cx + s / 4, cy - s / 2}, {cx + s / 2, cy + s / 8}};
      fill_poly(ctx, head, 3, color);
      break;
    }
    case ICON_APP: {
      graphics_context_set_stroke_color(ctx, color);
      graphics_context_set_stroke_width(ctx, 3);
      graphics_draw_round_rect(ctx, GRect(cx - s / 2, cy - s / 2, s, s), 5);
      GPoint play[] = {{cx - s / 5, cy - s / 4}, {cx + s / 4, cy}, {cx - s / 5, cy + s / 4}};
      fill_poly(ctx, play, 3, color);
      break;
    }
  }
}

static void draw_button(GContext *ctx, GRect rect, Icon icon, int icon_size, int radius) {
  graphics_context_set_fill_color(ctx, GColorOxfordBlue);
  graphics_fill_rect(ctx, rect, radius, GCornersAll);
  draw_icon(ctx, icon,
            GPoint(rect.origin.x + rect.size.w / 2, rect.origin.y + rect.size.h / 2),
            icon_size, GColorWhite);
}

static void draw_wheel(GContext *ctx) {
  int scroll = view_scroll();
  GRect outer = GRect(WHEEL_CX - WHEEL_OUTER, WHEEL_CY - WHEEL_OUTER - scroll,
                      WHEEL_OUTER * 2, WHEEL_OUTER * 2);
  uint16_t thickness = WHEEL_OUTER - WHEEL_INNER;
  graphics_context_set_antialiased(ctx, true);
  graphics_context_set_fill_color(ctx, GColorOxfordBlue);
  graphics_fill_radial(ctx, outer, GOvalScaleModeFitCircle, thickness,
                       DEG_TO_TRIGANGLE(318), DEG_TO_TRIGANGLE(360));
  graphics_fill_radial(ctx, outer, GOvalScaleModeFitCircle, thickness,
                       DEG_TO_TRIGANGLE(0), DEG_TO_TRIGANGLE(42));
  graphics_fill_radial(ctx, outer, GOvalScaleModeFitCircle, thickness,
                       DEG_TO_TRIGANGLE(48), DEG_TO_TRIGANGLE(132));
  graphics_fill_radial(ctx, outer, GOvalScaleModeFitCircle, thickness,
                       DEG_TO_TRIGANGLE(138), DEG_TO_TRIGANGLE(222));
  graphics_fill_radial(ctx, outer, GOvalScaleModeFitCircle, thickness,
                       DEG_TO_TRIGANGLE(228), DEG_TO_TRIGANGLE(312));
  int mid = (WHEEL_INNER + WHEEL_OUTER) / 2;
  draw_icon(ctx, ICON_UP, GPoint(WHEEL_CX, WHEEL_CY - mid - scroll), 20, GColorWhite);
  draw_icon(ctx, ICON_RIGHT, GPoint(WHEEL_CX + mid, WHEEL_CY - scroll), 20, GColorWhite);
  draw_icon(ctx, ICON_DOWN, GPoint(WHEEL_CX, WHEEL_CY + mid - scroll), 20, GColorWhite);
  draw_icon(ctx, ICON_LEFT, GPoint(WHEEL_CX - mid, WHEEL_CY - scroll), 20, GColorWhite);
  graphics_context_set_fill_color(ctx, GColorLightGray);
  graphics_fill_circle(ctx, GPoint(WHEEL_CX, WHEEL_CY - scroll), WHEEL_OK);
  text(ctx, "OK", FONT_KEY_GOTHIC_18_BOLD,
       GRect(WHEEL_CX - WHEEL_OK, WHEEL_CY - 11 - scroll, WHEEL_OK * 2, 22),
       GColorBlack, GTextAlignmentCenter);
}

static Action dpad_action(int x, int y) {
  int dx = x - WHEEL_CX;
  int dy = y - WHEEL_CY;
  int d2 = dx * dx + dy * dy;
  if (d2 <= WHEEL_INNER * WHEEL_INNER) return TV_OK;
  if (abs(dy) >= abs(dx)) return dy < 0 ? TV_UP : TV_DOWN;
  return dx < 0 ? TV_LEFT : TV_RIGHT;
}

static Action remote_action_at(int x, int content_y) {
  if (content_y < BOTTOM_STOP_Y) {
    if (content_y >= MUTE_Y) return x < HOME_X ? MUTE : TV_HOME;
    return dpad_action(x, content_y);
  }
  if (x >= VOL_X) return content_y < VOL_Y + VOL_HALF ? VOLUME_UP : VOLUME_DOWN;
  if (content_y < PLAY_Y + PLAY_H) return PLAY_PAUSE;
  if (content_y < TRANSPORT_Y + TRANSPORT_H) {
    return x < TRANSPORT_X + TRANSPORT_W / 2 ? REWIND : FAST_FORWARD;
  }
  return OPEN_MORE;
}

static Action header_action_at(int x) {
  if (x < TITLE_X) return TV_BACK;
  if (x < POWER_X) return OPEN_TVS;
  return TV_POWER;
}

static void draw_remote(GContext *ctx) {
  int scroll = view_scroll();
  draw_wheel(ctx);

  GRect mute = local_rect(GRect(MUTE_X, MUTE_Y, MUTE_W, MUTE_H));
  GRect home = local_rect(GRect(HOME_X, HOME_Y, HOME_W, HOME_H));
  graphics_context_set_fill_color(ctx, GColorOxfordBlue);
  graphics_fill_rect(ctx, mute, 0, GCornerNone);
  graphics_fill_rect(ctx, home, 0, GCornerNone);
  stroke_line(ctx, GPoint(HOME_X, MUTE_Y - scroll), GPoint(HOME_X, MUTE_Y + MUTE_H - scroll), 2, GColorBlack);
  draw_icon(ctx, ICON_MUTE, GPoint(MUTE_X + 24, MUTE_Y + MUTE_H / 2 - scroll), 20, GColorWhite);
  draw_icon(ctx, ICON_HOME, GPoint(HOME_X + HOME_W - 24, HOME_Y + HOME_H / 2 - scroll), 22, GColorWhite);

  GRect volume = local_rect(GRect(VOL_X, VOL_Y, VOL_W, VOL_H));
  GRect play = local_rect(GRect(PLAY_X, PLAY_Y, PLAY_W, PLAY_H));
  GRect transport = local_rect(GRect(TRANSPORT_X, TRANSPORT_Y, TRANSPORT_W, TRANSPORT_H));
  GRect more = local_rect(GRect(MORE_X, MORE_Y, MORE_W, MORE_H));
  graphics_context_set_fill_color(ctx, GColorOxfordBlue);
  graphics_fill_rect(ctx, volume, 0, GCornerNone);
  graphics_fill_rect(ctx, play, 0, GCornerNone);
  graphics_fill_rect(ctx, transport, 0, GCornerNone);
  graphics_fill_rect(ctx, more, 0, GCornerNone);
  stroke_line(ctx, GPoint(VOL_X, VOL_Y - scroll), GPoint(VOL_X, VOL_Y + VOL_H - scroll), 2, GColorBlack);
  stroke_line(ctx, GPoint(TRANSPORT_X, TRANSPORT_Y - scroll),
              GPoint(TRANSPORT_X + TRANSPORT_W, TRANSPORT_Y - scroll), 2, GColorBlack);
  stroke_line(ctx, GPoint(MORE_X, MORE_Y - scroll), GPoint(MORE_X + MORE_W, MORE_Y - scroll), 2, GColorBlack);
  stroke_line(ctx, GPoint(VOL_X, VOL_Y + VOL_HALF - scroll),
              GPoint(VOL_X + VOL_W, VOL_Y + VOL_HALF - scroll), 2, GColorBlack);
  int mid_x = TRANSPORT_X + TRANSPORT_W / 2;
  stroke_line(ctx, GPoint(mid_x, TRANSPORT_Y - scroll),
              GPoint(mid_x, TRANSPORT_Y + TRANSPORT_H - scroll), 2, GColorBlack);
  draw_icon(ctx, ICON_PLAY_PAUSE, GPoint(PLAY_X + PLAY_W / 2, PLAY_Y + PLAY_H / 2 - scroll), 28, GColorWhite);
  draw_icon(ctx, ICON_REWIND,
            GPoint(TRANSPORT_X + TRANSPORT_W / 4, TRANSPORT_Y + TRANSPORT_H / 2 - scroll),
            24, GColorWhite);
  draw_icon(ctx, ICON_FORWARD,
            GPoint(TRANSPORT_X + 3 * TRANSPORT_W / 4, TRANSPORT_Y + TRANSPORT_H / 2 - scroll),
            24, GColorWhite);
  draw_icon(ctx, ICON_MORE, GPoint(MORE_X + MORE_W / 2, MORE_Y + MORE_H / 2 - scroll), 26, GColorWhite);
  draw_icon(ctx, ICON_VOL_UP, GPoint(VOL_X + VOL_W / 2, VOL_Y + VOL_HALF / 2 - scroll), 24, GColorWhite);
  draw_icon(ctx, ICON_VOL_DOWN,
            GPoint(VOL_X + VOL_W / 2, VOL_Y + VOL_HALF + VOL_HALF / 2 - scroll), 24, GColorWhite);
}

static int item_count(void) {
  switch (page) {
    case MORE: return ARRAY_LENGTH(MORE_ITEMS);
    case APPS: return app_count;
    case TVS: return tv_count;
    default: return 0;
  }
}

static Item item_at(int index) {
  if (page == MORE) return MORE_ITEMS[index];
  if (page == TVS) return (Item){tv_display[index], SELECT_TV_FIRST + tv_ids[index] - 1, ICON_TV};
  return (Item){app_labels[index], LAUNCH_FIRST + app_ids[index] - 1, ICON_APP};
}

static const char *title(void) {
  switch (page) {
    case MORE: return "More controls";
    case APPS: return "Apps";
    case TVS: return "Select TV";
    default: {
      int index = tv_index(active_tv);
      return index >= 0 ? tv_labels[index] : "Pebble TV Remote";
    }
  }
}

static void draw_menu(GContext *ctx) {
  int count = item_count();
  if (count == 0) {
    text(ctx, page == TVS ? "Add TVs in\nPebble app settings" : "Enable shortcuts in\nPebble app settings",
         FONT_KEY_GOTHIC_18, GRect(10, 64, SCREEN_W - 20, 52), GColorWhite, GTextAlignmentCenter);
    return;
  }
  int first = selection >= MENU_ROWS ? selection - MENU_ROWS + 1 : 0;
  for (int i = first; i < count && i < first + MENU_ROWS; i++) {
    Item item = item_at(i);
    GRect row = GRect(4, MENU_TOP + (i - first) * (MENU_ROW_H + MENU_ROW_GAP),
                      SCREEN_W - 8, MENU_ROW_H);
    bool active = i == selection;
    graphics_context_set_fill_color(ctx, active ? GColorLightGray : GColorOxfordBlue);
    graphics_fill_rect(ctx, row, 10, GCornersAll);
    GColor ink = active ? GColorBlack : GColorWhite;
    draw_icon(ctx, item.icon, GPoint(row.origin.x + 24, row.origin.y + row.size.h / 2), 22, ink);
    text(ctx, item.label, FONT_KEY_GOTHIC_18,
         GRect(row.origin.x + 42, row.origin.y + 16, row.size.w - 50, 24), ink, GTextAlignmentLeft);
    add_hit(row, item.action);
  }
  if (count > MENU_ROWS) {
    int track_h = MENU_ROWS * MENU_ROW_H + (MENU_ROWS - 1) * MENU_ROW_GAP;
    int thumb_h = track_h * MENU_ROWS / count;
    if (thumb_h < 16) thumb_h = 16;
    int max_first = count - MENU_ROWS;
    int thumb_y = MENU_TOP + (max_first ? (track_h - thumb_h) * first / max_first : 0);
    graphics_context_set_fill_color(ctx, GColorLightGray);
    graphics_fill_rect(ctx, GRect(SCREEN_W - 4, thumb_y, 2, thumb_h), 0, GCornerNone);
  }
}

static void draw_notice(GContext *ctx) {
  if (!notice_active) return;
  GRect rect = GRect(NOTICE_X, NOTICE_Y, NOTICE_W, NOTICE_H);
  graphics_context_set_fill_color(ctx, GColorLightGray);
  graphics_fill_rect(ctx, rect, 10, GCornersAll);
  GFont font = fonts_get_system_font(FONT_KEY_GOTHIC_14_BOLD);
  GRect box = GRect(rect.origin.x + 8, rect.origin.y + 4, rect.size.w - 16, rect.size.h - 8);
  GSize size = graphics_text_layout_get_content_size(notice, font, box,
                                                     GTextOverflowModeWordWrap, GTextAlignmentCenter);
  if (size.h < box.size.h) box.origin.y += (box.size.h - size.h) / 2;
  graphics_context_set_text_color(ctx, GColorBlack);
  graphics_draw_text(ctx, notice, font, box, GTextOverflowModeWordWrap, GTextAlignmentCenter, NULL);
}

static void draw_header_title(GContext *ctx, const char *value, GRect box) {
  GFont font = fonts_get_system_font(FONT_KEY_GOTHIC_18_BOLD);
  GSize size = graphics_text_layout_get_content_size(value, font, GRect(0, 0, 1000, 22),
                                                     GTextOverflowModeTrailingEllipsis, GTextAlignmentCenter);
  if (size.w > box.size.w) {
    font = fonts_get_system_font(FONT_KEY_GOTHIC_14_BOLD);
    box.origin.y += 2;
    box.size.h = 18;
  }
  graphics_context_set_text_color(ctx, GColorWhite);
  graphics_draw_text(ctx, value, font, box, GTextOverflowModeTrailingEllipsis, GTextAlignmentCenter, NULL);
}

static void draw_chrome(Layer *layer, GContext *ctx) {
  GRect bounds = layer_get_bounds(layer);
  graphics_context_set_fill_color(ctx, GColorBlack);
  graphics_fill_rect(ctx, GRect(0, 0, bounds.size.w, HEADER_H), 0, GCornerNone);
  if (page == REMOTE) {
    draw_button(ctx, GRect(BACK_X, BACK_Y, BACK_W, BACK_H), ICON_BACK, 24, 0);
    draw_button(ctx, GRect(POWER_X, POWER_Y, POWER_W, POWER_H), ICON_POWER, 22, 0);
    draw_header_title(ctx, title(), GRect(TITLE_X, 13, TITLE_W, 22));
  } else {
    text(ctx, title(), FONT_KEY_GOTHIC_18_BOLD,
         GRect(4, 13, MENU_BACK_X - 4, 22), GColorWhite, GTextAlignmentCenter);
    draw_button(ctx, GRect(MENU_BACK_X, MENU_BACK_Y, MENU_BACK_SIZE, MENU_BACK_SIZE), ICON_BACK, 20, 10);
  }
}

static void draw_content(Layer *layer, GContext *ctx) {
  hit_count = 0;
  graphics_context_set_antialiased(ctx, true);
  GRect bounds = layer_get_bounds(layer);
  graphics_context_set_fill_color(ctx, GColorBlack);
  graphics_fill_rect(ctx, bounds, 0, GCornerNone);
  if (page == REMOTE) draw_remote(ctx);
  else draw_menu(ctx);
  draw_notice(ctx);
}

static void cancel_timer(AppTimer **timer) {
  if (*timer) app_timer_cancel(*timer);
  *timer = NULL;
}

static void reset_commands(void) {
  cancel_timer(&command_timer);
  pending_id = 0;
  queue_length = 0;
}

static bool send(Action action, int32_t id) {
  DictionaryIterator *outbox;
  if (app_message_outbox_begin(&outbox) != APP_MSG_OK) return false;
  dict_write_int32(outbox, MESSAGE_KEY_Action, action);
  if (id > 0) dict_write_int32(outbox, MESSAGE_KEY_RequestId, id);
  dict_write_end(outbox);
  return app_message_outbox_send() == APP_MSG_OK;
}

static void no_reply(void *context) {
  command_timer = NULL;
  set_feedback(pending_action == REFRESH ? "Phone did not reply" : "Result unknown");
  reset_commands();
  redraw();
}

static void next_command(void) {
  if (pending_id || !queue_length) return;
  Action action = queue[0];
  unsigned remaining = --queue_length;
  memmove(queue, queue + 1, remaining * sizeof(queue[0]));
  serial = serial == INT32_MAX ? 1 : serial + 1;
  if (!send(action, serial)) {
    set_feedback("Phone busy. Try again");
    reset_commands();
    redraw();
    return;
  }
  pending_id = serial;
  pending_action = action;
  command_timer = app_timer_register(6000, no_reply, NULL);
  redraw();
}

static void go(Page target) {
  page = target;
  selection = 0;
  if (target == TVS) {
    int index = tv_index(active_tv);
    if (index >= 0) selection = index;
  }
  touch_down = false;
  touch_moved = false;
  touch_dragging = false;
  redraw();
}

static void set_scroll(int next) {
  if (page != REMOTE) return;
  int limit = max_scroll();
  if (next < 0) next = 0;
  if (next > limit) next = limit;
  if (next == remote_scroll) return;
  remote_scroll = next;
  redraw_content();
}

static void scroll_by(int delta) { set_scroll(remote_scroll + delta); }

static void snap_scroll(void) {
  if (page != REMOTE) return;
  int limit = max_scroll();
  set_scroll(remote_scroll * 2 >= limit ? limit : 0);
}

static void choose(Action action) {
  switch (action) {
    case OPEN_MORE: go(MORE); return;
    case OPEN_APPS: go(APPS); return;
    case OPEN_TVS: go(TVS); return;
    case UI_BACK:
      if (page == MORE) go(REMOTE);
      else if (page != REMOTE) go(MORE);
      return;
    default: break;
  }
  if (!bluetooth || !companion_ready) {
    set_feedback("Connect the Pebble app");
  } else if (connection == MISSING) {
    set_feedback("Open watchapp settings");
  } else if (queue_length == QUEUE_SIZE) {
    set_feedback("Busy. Try again");
  } else {
    queue[queue_length++] = action;
    next_command();
  }
  redraw();
}

static void hello(void *context) {
  hello_timer = NULL;
  if (companion_ready || !bluetooth || hello_attempts >= 5) return;
  hello_attempts++;
  send(HELLO, 0);
  hello_timer = app_timer_register(900, hello, NULL);
}

static void connection_changed(bool connected) {
  bluetooth = connected;
  companion_ready = false;
  connection = 0;
  foreground[0] = '\0';
  reset_commands();
  cancel_timer(&hello_timer);
  if (connected) {
    hello_attempts = 0;
    hello_timer = app_timer_register(200, hello, NULL);
  }
  sync_status_notice();
  set_feedback(connected ? "" : "Reconnect the phone");
  redraw();
}

static void read_foreground(DictionaryIterator *inbox) {
  Tuple *value = dict_find(inbox, MESSAGE_KEY_Foreground);
  if (value && value->type == TUPLE_CSTRING) {
    snprintf(foreground, sizeof(foreground), "%s", value->value->cstring);
  }
}

static void read_tvs(const Tuple *value) {
  if (!value || value->type != TUPLE_CSTRING || value->length >= 256) return;
  if (value->length == 0) {
    tv_count = 0;
    active_tv = 0;
    sync_tv_selection();
    return;
  }
  char wire[256];
  memcpy(wire, value->value, value->length);
  wire[value->length] = '\0';
  uint8_t ids[MAX_TVS];
  char labels[MAX_TVS][MAX_LABEL_BYTES + 1];
  unsigned count = 0;
  char *part = wire;
  while (*part) {
    if (count == MAX_TVS) return;
    char *separator = strchr(part, ':');
    char *next = strchr(part, ';');
    if (!separator || (next && separator > next) || separator == part) return;
    *separator = '\0';
    char *end;
    long id = strtol(part, &end, 10);
    if (*end || id < 1 || id > MAX_TVS) return;
    char *label = separator + 1;
    if (next) *next = '\0';
    size_t label_length = strlen(label);
    if (label_length == 0 || label_length > MAX_LABEL_BYTES) return;
    for (unsigned i = 0; i < count; i++) if (ids[i] == id) return;
    ids[count] = (uint8_t)id;
    snprintf(labels[count], sizeof(labels[count]), "%s", label);
    count++;
    if (!next) break;
    part = next + 1;
  }
  memcpy(tv_ids, ids, count * sizeof(ids[0]));
  memcpy(tv_labels, labels, count * sizeof(labels[0]));
  tv_count = count;
  if (tv_index(active_tv) < 0) active_tv = count ? tv_ids[0] : 0;
  sync_tv_selection();
}

static void read_active(const Tuple *value) {
  if (!value || value->type != TUPLE_INT) return;
  int32_t id = value->value->int32;
  if (id < 0 || id > MAX_TVS) return;
  uint8_t previous = active_tv;
  active_tv = (uint8_t)id;
  if (tv_count && tv_index(active_tv) < 0) active_tv = tv_ids[0];
  if (active_tv != previous) sync_tv_selection();
  else format_tvs();
}

static void read_shortcuts(const Tuple *value) {
  if (!value || value->type != TUPLE_CSTRING || value->length >= 256) return;
  if (value->length == 0) {
    app_count = 0;
    if (page == APPS) selection = 0;
    return;
  }
  char wire[256];
  memcpy(wire, value->value, value->length);
  wire[value->length] = '\0';
  uint8_t ids[MAX_APPS];
  char labels[MAX_APPS][MAX_LABEL_BYTES + 1];
  unsigned count = 0;
  char *part = wire;
  while (*part) {
    if (count == MAX_ENABLED) return;
    char *separator = strchr(part, ':');
    char *next = strchr(part, ';');
    if (!separator || (next && separator > next) || separator == part) return;
    *separator = '\0';
    char *end;
    long id = strtol(part, &end, 10);
    if (*end || id < 1 || id > MAX_APPS) return;
    char *label = separator + 1;
    if (next) *next = '\0';
    size_t label_length = strlen(label);
    if (label_length == 0 || label_length > MAX_LABEL_BYTES) return;
    for (unsigned i = 0; i < count; i++) if (ids[i] == id) return;
    ids[count] = id;
    snprintf(labels[count], sizeof(labels[count]), "%s", label);
    count++;
    if (!next) break;
    part = next + 1;
  }
  memcpy(app_ids, ids, count * sizeof(ids[0]));
  memcpy(app_labels, labels, count * sizeof(labels[0]));
  app_count = count;
  if (page == APPS) selection = 0;
}

static void receive(DictionaryIterator *inbox, void *context) {
  Tuple *state = dict_find(inbox, MESSAGE_KEY_Connection);
  Tuple *reset = dict_find(inbox, MESSAGE_KEY_Reset);
  Tuple *order = dict_find(inbox, MESSAGE_KEY_Shortcuts);
  Tuple *id = dict_find(inbox, MESSAGE_KEY_RequestId);
  Tuple *result = dict_find(inbox, MESSAGE_KEY_Result);
  Tuple *tvs = dict_find(inbox, MESSAGE_KEY_Tvs);
  Tuple *active = dict_find(inbox, MESSAGE_KEY_ActiveTv);
  if (!bluetooth) return;
  if (reset) {
    reset_commands();
    foreground[0] = '\0';
    notice_hide();
  }
  if (state) {
    // A reply to a hello may race the startup probe. Keep the more specific result.
    Result received = state->value->int32;
    if (received != CONFIGURED || reset || !companion_ready || connection == MISSING) {
      connection = received;
    }
    companion_ready = true;
    cancel_timer(&hello_timer);
    read_foreground(inbox);
    sync_status_notice();
  }
  if (order) read_shortcuts(order);
  if (tvs) read_tvs(tvs);
  if (active) read_active(active);

  if (id && result && pending_id && id->value->int32 == pending_id) {
    Result code = result->value->int32;
    bool refresh = pending_action == REFRESH;
    bool select = pending_action >= SELECT_TV_FIRST;
    cancel_timer(&command_timer);
    pending_id = 0;
    if (!select && (code != ONLINE || refresh || connection != ASLEEP)) connection = code;
    if (refresh) read_foreground(inbox);
    else if (!select && (pending_action == TV_HOME || pending_action == TV_POWER ||
             pending_action >= LAUNCH_FIRST || code == UNREACHABLE || code == ADB_DOWN ||
             code == TIMEOUT)) {
      foreground[0] = '\0';
    }
    sync_status_notice();
    if (code == ONLINE || (refresh && code == ASLEEP)) {
      vibes_short_pulse();
      next_command();
    } else {
      queue_length = 0;
      set_feedback(select ? "Could not select TV"
        : (!refresh && (code == TIMEOUT || code == UNREACHABLE || code == INVALID ||
           code == REJECTED) ? "Result unknown" : ""));
    }
  }
  redraw();
}

static void outbox_failed(DictionaryIterator *outbox, AppMessageResult reason, void *context) {
  Tuple *id = dict_find(outbox, MESSAGE_KEY_RequestId);
  if (id && pending_id && id->value->int32 == pending_id) {
    set_feedback(pending_action == REFRESH ? "Could not reach phone" : "Result unknown");
    reset_commands();
    redraw();
  }
}

static void select_click(ClickRecognizerRef recognizer, void *context) {
  if (page == REMOTE) choose(TV_OK);
  else if (item_count()) choose(item_at(selection).action);
}

static void select_hold(ClickRecognizerRef recognizer, void *context) {
  if (page == REMOTE) choose(OPEN_MORE);
}

static void vertical(int direction) {
  if (page == REMOTE) {
    set_scroll(direction < 0 ? 0 : max_scroll());
    return;
  }
  int count = item_count();
  if (count) selection = (selection + direction + count) % count;
  redraw_content();
}

static void up_click(ClickRecognizerRef recognizer, void *context) { vertical(-1); }
static void down_click(ClickRecognizerRef recognizer, void *context) { vertical(1); }

static void stop_volume_repeat(void) {
  if (volume_timer) app_timer_cancel(volume_timer);
  volume_timer = NULL;
  volume_hold_action = 0;
}

static void volume_repeat(void *context) {
  volume_timer = NULL;
  if (!volume_hold_action) return;
  if (!pending_id && queue_length == 0 && bluetooth && companion_ready && connection != MISSING) {
    choose(volume_hold_action);
  }
  if (volume_hold_action) {
    volume_timer = app_timer_register(VOLUME_REPEAT_MS, volume_repeat, NULL);
  }
}

static void volume_hold_start(Action action) {
  stop_volume_repeat();
  volume_hold_action = action;
  choose(action);
  volume_timer = app_timer_register(VOLUME_REPEAT_MS, volume_repeat, NULL);
}

static void up_hold(ClickRecognizerRef recognizer, void *context) {
  volume_hold_start(VOLUME_UP);
}

static void down_hold(ClickRecognizerRef recognizer, void *context) {
  volume_hold_start(VOLUME_DOWN);
}

static void volume_release(ClickRecognizerRef recognizer, void *context) {
  stop_volume_repeat();
}

static void back_click(ClickRecognizerRef recognizer, void *context) {
  if (page == REMOTE) window_stack_pop(true);
  else if (page == MORE) go(REMOTE);
  else go(MORE);
}

static void click_config(void *context) {
  window_single_click_subscribe(BUTTON_ID_UP, up_click);
  window_single_click_subscribe(BUTTON_ID_DOWN, down_click);
  window_single_click_subscribe(BUTTON_ID_SELECT, select_click);
  window_single_click_subscribe(BUTTON_ID_BACK, back_click);
  window_long_click_subscribe(BUTTON_ID_UP, VOLUME_HOLD_MS, up_hold, volume_release);
  window_long_click_subscribe(BUTTON_ID_DOWN, VOLUME_HOLD_MS, down_hold, volume_release);
  window_long_click_subscribe(BUTTON_ID_SELECT, 500, select_hold, NULL);
}

#ifdef PBL_TOUCH
static void touch(const TouchEvent *event, void *context) {
  GPoint point = GPoint(event->x, event->y);
  if (event->type == TouchEvent_Touchdown) {
    touch_down = !event->non_navigational;
    touch_start = point;
    touch_last_y = event->y;
    touch_moved = false;
    touch_dragging = false;
    return;
  }
  if (!touch_down) return;
  if (event->type == TouchEvent_PositionUpdate) {
    int dx = point.x - touch_start.x;
    int dy = point.y - touch_start.y;
    bool inside = touch_start.y >= VIEWPORT_Y && touch_start.y < VIEWPORT_Y + VIEWPORT_H;
    if (!touch_dragging && inside && page == REMOTE && abs(dy) > 10 && abs(dy) > abs(dx)) {
      touch_dragging = true;
    }
    if (touch_dragging) {
      scroll_by(-(point.y - touch_last_y));
      touch_last_y = point.y;
      touch_moved = true;
    } else if (abs(dx) > 12 || abs(dy) > 12) {
      touch_moved = true;
    }
    return;
  }
  if (event->type != TouchEvent_Liftoff) return;
  int dx = point.x - touch_start.x;
  int dy = point.y - touch_start.y;
  if (abs(dx) > 12 || abs(dy) > 12) touch_moved = true;
  bool dragged = touch_dragging;
  bool tap = !dragged && !touch_moved;
  touch_down = false;
  touch_dragging = false;
  touch_moved = false;
  if (dragged) snap_scroll();
  if (!tap) return;
  if (notice_active) {
    GRect notice_rect = GRect(NOTICE_X, VIEWPORT_Y + NOTICE_Y, NOTICE_W, NOTICE_H);
    if (grect_contains_point(&notice_rect, &point)) {
      notice_hide();
      return;
    }
    notice_hide();
  }
  if (page == REMOTE) {
    if (point.y < HEADER_H) {
      choose(header_action_at(point.x));
    } else if (point.y >= VIEWPORT_Y) {
      int content_y = (point.y - VIEWPORT_Y) + remote_scroll;
      choose(remote_action_at(point.x, content_y));
    }
    return;
  }
  GRect menu_back = GRect(MENU_BACK_X, MENU_BACK_Y, MENU_BACK_SIZE, MENU_BACK_SIZE);
  if (grect_contains_point(&menu_back, &point)) {
    choose(UI_BACK);
    return;
  }
  for (unsigned i = 0; i < hit_count; i++) {
    if (grect_contains_point(&hits[i].rect, &point)) {
      choose(hits[i].action);
      return;
    }
  }
}

static void appear(Window *current) {
  touch_service_subscribe(touch, NULL);
}

static void disappear(Window *current) {
  touch_service_unsubscribe();
  stop_volume_repeat();
  touch_down = false;
  touch_dragging = false;
  touch_moved = false;
}
#endif

int main(void) {
  time_t seconds;
  uint16_t milliseconds;
  time_ms(&seconds, &milliseconds);
  serial = (seconds % 2000000) * 1000 + milliseconds;
  window = window_create();
  window_set_background_color(window, GColorBlack);
  Layer *root = window_get_root_layer(window);
  layer_set_update_proc(root, draw_chrome);
  content_layer = layer_create(GRect(0, VIEWPORT_Y, SCREEN_W, VIEWPORT_H));
  layer_set_clips(content_layer, true);
  layer_set_update_proc(content_layer, draw_content);
  layer_add_child(root, content_layer);
  window_set_click_config_provider(window, click_config);
#ifdef PBL_TOUCH
  window_set_window_handlers(window, (WindowHandlers){.appear = appear, .disappear = disappear});
#endif
  app_message_register_inbox_received(receive);
  app_message_register_outbox_failed(outbox_failed);
  app_message_open(1024, 64);
  connection_service_subscribe((ConnectionHandlers){.pebble_app_connection_handler = connection_changed});
  window_stack_push(window, true);
  connection_changed(connection_service_peek_pebble_app_connection());
  app_event_loop();
  connection_service_unsubscribe();
  cancel_timer(&hello_timer);
  if (notice_timer) app_timer_cancel(notice_timer);
  notice_timer = NULL;
  stop_volume_repeat();
  reset_commands();
  layer_destroy(content_layer);
  window_destroy(window);
}
