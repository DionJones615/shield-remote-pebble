// SPDX-License-Identifier: GPL-3.0-only
#include <pebble.h>
#include <stdlib.h>

// AppMessage action and result IDs are shared with src/pkjs/remote.js.
typedef enum {
  HELLO = -1, REFRESH = 0, PLAY_PAUSE, VOLUME_UP, VOLUME_DOWN, MUTE,
  TV_UP, TV_DOWN, TV_LEFT, TV_RIGHT, TV_OK, TV_BACK, TV_HOME, REWIND, FAST_FORWARD,
  LAUNCH_FIRST = 101,
  OPEN_MORE = 200, OPEN_NAV, OPEN_VIDEO, OPEN_APPS, OPEN_TVS,
  SELECT_TV_FIRST = 210
} Action;

typedef enum {
  CONFIGURED = 1, MISSING, ONLINE, ASLEEP, UNREACHABLE, ADB_DOWN, DENIED,
  INVALID, TIMEOUT, REJECTED
} Result;

typedef enum { NAV, VIDEO, MORE, APPS, TVS } Page;

typedef struct {
  GRect rect;
  const char *label;
  Action action;
} Control;

typedef struct {
  const char *label;
  Action action;
} Item;

#define MAX_CONTROLS 10
#define QUEUE_SIZE 5
#define VISIBLE_ROWS 4
#define MAX_APPS 12
#define MAX_ENABLED 8
#define MAX_LABEL_BYTES 20
#define MAX_TVS 8

static const Item MORE_ITEMS[] = {
  {"TVs", OPEN_TVS}, {"Apps", OPEN_APPS}, {"Refresh status", REFRESH},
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
static Layer *surface;
static Page page;
static Page last_remote = NAV;
static int selection;
static char foreground[41];
static const char *feedback = "";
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
static Control controls[MAX_CONTROLS];
static unsigned control_count;
static bool touch_down;
static GPoint touch_start;

static void redraw(void) { layer_mark_dirty(surface); }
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

static void text(GContext *ctx, const char *value, const char *font,
                 GRect rectangle, GColor color, GTextAlignment align) {
  graphics_context_set_text_color(ctx, color);
  graphics_draw_text(ctx, value, fonts_get_system_font(font), rectangle,
                     GTextOverflowModeTrailingEllipsis, align, NULL);
}

static void control(GContext *ctx, Control button, bool highlighted) {
  if (control_count < MAX_CONTROLS) controls[control_count++] = button;
  graphics_context_set_fill_color(ctx, highlighted ? GColorLightGray : GColorOxfordBlue);
  graphics_fill_rect(ctx, button.rect, 6, GCornersAll);
  GRect label_rect = button.rect;
  label_rect.origin.y += (button.rect.size.h - 23) / 2;
  label_rect.size.h = 23;
  text(ctx, button.label, FONT_KEY_GOTHIC_18_BOLD, label_rect,
       highlighted ? GColorBlack : GColorWhite, GTextAlignmentCenter);
}

static void tab(GContext *ctx, GRect rect, const char *label, Action action, bool active) {
  if (control_count < MAX_CONTROLS) controls[control_count++] = (Control){rect, label, action};
  graphics_context_set_fill_color(ctx, active ? GColorLightGray : GColorOxfordBlue);
  graphics_fill_rect(ctx, rect, 4, GCornersAll);
  text(ctx, label, FONT_KEY_GOTHIC_14_BOLD, rect,
       active ? GColorBlack : GColorWhite, GTextAlignmentCenter);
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
  if (page == TVS) return (Item){tv_display[index], SELECT_TV_FIRST + tv_ids[index] - 1};
  return (Item){app_labels[index], LAUNCH_FIRST + app_ids[index] - 1};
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

static void draw_video(GContext *ctx) {
  const Control video[] = {
    {GRect(12, 68, 176, 30), "Play / Pause", PLAY_PAUSE},
    {GRect(12, 102, 85, 28), "Rewind", REWIND},
    {GRect(103, 102, 85, 28), "Forward", FAST_FORWARD},
    {GRect(12, 134, 85, 28), "Volume −", VOLUME_DOWN},
    {GRect(103, 134, 85, 28), "Volume +", VOLUME_UP},
    {GRect(12, 166, 85, 26), "Mute", MUTE},
    {GRect(103, 166, 85, 26), "Back", TV_BACK},
  };
  for (unsigned i = 0; i < ARRAY_LENGTH(video); i++) control(ctx, video[i], false);
}

static void draw_navigation(GContext *ctx) {
  const Control nav[] = {
    {GRect(71, 68, 58, 28), "Up", TV_UP},
    {GRect(9, 98, 58, 30), "Left", TV_LEFT},
    {GRect(71, 98, 58, 30), "OK", TV_OK},
    {GRect(133, 98, 58, 30), "Right", TV_RIGHT},
    {GRect(71, 130, 58, 28), "Down", TV_DOWN},
    {GRect(12, 162, 85, 28), "Mute", MUTE},
    {GRect(103, 162, 85, 28), "Back", TV_BACK},
  };
  for (unsigned i = 0; i < ARRAY_LENGTH(nav); i++) control(ctx, nav[i], false);
}

static void draw_menu(GContext *ctx) {
  int count = item_count();
  if (count == 0) {
    text(ctx, page == TVS ? "Add TVs in\nPebble app settings" : "Enable shortcuts in\nPebble app settings",
         FONT_KEY_GOTHIC_18, GRect(10, 96, 180, 52), GColorWhite, GTextAlignmentCenter);
    return;
  }
  int first = selection >= VISIBLE_ROWS ? selection - VISIBLE_ROWS + 1 : 0;
  for (int i = first; i < count && i < first + VISIBLE_ROWS; i++) {
    Item item = item_at(i);
    control(ctx, (Control){GRect(12, 72 + (i - first) * 30, 176, 28),
                           item.label, item.action}, i == selection);
  }
  if (count > VISIBLE_ROWS) {
    graphics_context_set_fill_color(ctx, GColorLightGray);
    graphics_fill_rect(ctx, GRect(192, 72 + first * 116 / (count - VISIBLE_ROWS), 2, 15),
                       0, GCornerNone);
  }
}

static void draw(Layer *layer, GContext *ctx) {
  control_count = 0;
  graphics_context_set_fill_color(ctx, GColorBlack);
  graphics_fill_rect(ctx, layer_get_bounds(layer), 0, GCornerNone);
  text(ctx, title(), FONT_KEY_GOTHIC_24_BOLD, GRect(8, 0, 184, 26),
       GColorWhite, GTextAlignmentCenter);
  GColor status_color = connection == ONLINE && bluetooth ? GColorCeleste : GColorLightGray;
  text(ctx, connection_text(), FONT_KEY_GOTHIC_18, GRect(8, 25, 184, 21),
       status_color, GTextAlignmentCenter);
  tab(ctx, GRect(0, 46, 100, 20), "Navigation", OPEN_NAV, page == NAV);
  tab(ctx, GRect(100, 46, 100, 20), "Video", OPEN_VIDEO, page == VIDEO);

  if (page == NAV) {
    draw_navigation(ctx);
  } else if (page == VIDEO) {
    draw_video(ctx);
  } else {
    draw_menu(ctx);
  }

  text(ctx, feedback, FONT_KEY_GOTHIC_18_BOLD, GRect(8, 196, 184, 26),
       GColorWhite, GTextAlignmentCenter);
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
  feedback = pending_action == REFRESH ? "Phone did not reply" : "Result unknown";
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
    feedback = "Phone busy. Try again";
    reset_commands();
    redraw();
    return;
  }
  pending_id = serial;
  pending_action = action;
  command_timer = app_timer_register(6000, no_reply, NULL);
  feedback = action == REFRESH ? "Checking…" : "Sending…";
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
  redraw();
}

static void choose(Action action) {
  switch (action) {
    case OPEN_MORE:
      if (page == NAV || page == VIDEO) last_remote = page;
      go(MORE);
      return;
    case OPEN_NAV: go(NAV); return;
    case OPEN_VIDEO: go(VIDEO); return;
    case OPEN_APPS: go(APPS); return;
    case OPEN_TVS: go(TVS); return;
    default: break;
  }
  if (!bluetooth || !companion_ready) {
    feedback = "Connect the Pebble app";
  } else if (connection == MISSING) {
    feedback = "Open watchapp settings";
  } else if (queue_length == QUEUE_SIZE) {
    feedback = "Busy. Try again";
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
  feedback = connected ? "" : "Reconnect the phone";
  if (connected) {
    hello_attempts = 0;
    hello_timer = app_timer_register(200, hello, NULL);
  }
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
    feedback = "";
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
    else if (!select && (pending_action == TV_HOME || pending_action >= LAUNCH_FIRST ||
             code == UNREACHABLE || code == ADB_DOWN || code == TIMEOUT)) {
      foreground[0] = '\0';
    }
    if (code == ONLINE || (refresh && code == ASLEEP)) {
      feedback = refresh ? "Status updated" : select ? "TV selected" : "Command sent";
      next_command();
    } else {
      queue_length = 0;
      feedback = select ? "Could not select TV"
        : (!refresh && (code == TIMEOUT || code == UNREACHABLE || code == INVALID ||
           code == REJECTED) ? "Result unknown" : "");
    }
  }
  redraw();
}

static void outbox_failed(DictionaryIterator *outbox, AppMessageResult reason, void *context) {
  Tuple *id = dict_find(outbox, MESSAGE_KEY_RequestId);
  if (id && pending_id && id->value->int32 == pending_id) {
    feedback = pending_action == REFRESH ? "Could not reach phone" : "Result unknown";
    reset_commands();
    redraw();
  }
}

static void select_click(ClickRecognizerRef recognizer, void *context) {
  if (page == NAV) choose(TV_OK);
  else if (page == VIDEO) choose(PLAY_PAUSE);
  else if (item_count()) choose(item_at(selection).action);
}

static void select_hold(ClickRecognizerRef recognizer, void *context) {
  if (page == NAV || page == VIDEO) choose(OPEN_MORE);
}

static void vertical(int direction) {
  if (page == NAV) choose(direction < 0 ? TV_UP : TV_DOWN);
  else if (page == VIDEO) choose(direction < 0 ? VOLUME_UP : VOLUME_DOWN);
  else {
    int count = item_count();
    if (count) selection = (selection + direction + count) % count;
    redraw();
  }
}

static void up_click(ClickRecognizerRef recognizer, void *context) { vertical(-1); }
static void down_click(ClickRecognizerRef recognizer, void *context) { vertical(1); }

static void up_hold(ClickRecognizerRef recognizer, void *context) {
  if (page == NAV) choose(TV_LEFT);
}

static void down_hold(ClickRecognizerRef recognizer, void *context) {
  if (page == NAV) choose(TV_RIGHT);
  else if (page == VIDEO) choose(MUTE);
}

static void back_click(ClickRecognizerRef recognizer, void *context) {
  if (page == NAV || page == VIDEO) window_stack_pop(true);
  else if (page == MORE) go(last_remote);
  else go(MORE);
}

static void click_config(void *context) {
  window_single_click_subscribe(BUTTON_ID_UP, up_click);
  window_single_click_subscribe(BUTTON_ID_DOWN, down_click);
  window_single_click_subscribe(BUTTON_ID_SELECT, select_click);
  window_single_click_subscribe(BUTTON_ID_BACK, back_click);
  window_long_click_subscribe(BUTTON_ID_UP, 500, up_hold, NULL);
  window_long_click_subscribe(BUTTON_ID_DOWN, 500, down_hold, NULL);
  window_long_click_subscribe(BUTTON_ID_SELECT, 500, select_hold, NULL);
}

#ifdef PBL_TOUCH
static void touch(const TouchEvent *event, void *context) {
  GPoint point = GPoint(event->x, event->y);
  if (event->type == TouchEvent_Touchdown) {
    touch_down = !event->non_navigational;
    touch_start = point;
    return;
  }
  if (event->type == TouchEvent_PositionUpdate) {
    if (abs(point.x - touch_start.x) > 12 || abs(point.y - touch_start.y) > 12) touch_down = false;
    return;
  }
  if (event->type != TouchEvent_Liftoff) return;
  bool tapped = touch_down;
  touch_down = false;
  int dx = point.x - touch_start.x;
  int dy = point.y - touch_start.y;
  if (abs(dx) >= 30 && abs(dx) > abs(dy)) {
    if (dx < 0 && page == NAV) go(VIDEO);
    else if (dx > 0 && page == VIDEO) go(NAV);
    return;
  }
  if (!tapped) return;
  for (unsigned i = 0; i < control_count; i++) {
    if (grect_contains_point(&controls[i].rect, &touch_start) &&
        grect_contains_point(&controls[i].rect, &point)) {
      choose(controls[i].action);
      return;
    }
  }
}

static void appear(Window *current) {
  touch_service_subscribe(touch, NULL);
}

static void disappear(Window *current) {
  touch_service_unsubscribe();
  touch_down = false;
}
#endif

int main(void) {
  time_t seconds;
  uint16_t milliseconds;
  time_ms(&seconds, &milliseconds);
  serial = (seconds % 2000000) * 1000 + milliseconds;
  window = window_create();
  Layer *root = window_get_root_layer(window);
  surface = layer_create(layer_get_bounds(root));
  layer_set_update_proc(surface, draw);
  layer_add_child(root, surface);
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
  reset_commands();
  layer_destroy(surface);
  window_destroy(window);
}
