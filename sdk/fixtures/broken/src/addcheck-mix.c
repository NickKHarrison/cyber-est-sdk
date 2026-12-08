/*
 * The add-time checks' signal fixture (1.1007, EST-C041 to EST-C045: src/audio/est/review/addChecks.ts): an
 * effect with a Gain (dB, smoothed) and a Mix (%, smoothed) between the dry input and a wet path (the gained
 * input through a one-pole low-pass at 4 kHz), done right, so addcheck-mix.wasm comes out of the checks clean
 * (passing.json's `addcheck-mix-ok`), and each fault below (defined before including this file) is it with one
 * thing wrong. Every one still installs: no install rule sees these.
 *
 *   MX_ALIAS    the wet path is shaped, x + 0.3 x³ (bounded at ±2), at the plain rate: a 15 kHz tone's third harmonic
 *               folds back to 3 kHz at about −27 dBFS (EST-C041)
 *   MX_ZIPPER   Gain reaches the sound at once, unsmoothed: moving it clicks (EST-C042)
 *   MX_EVENTS   every event of a block is applied at the block's start, before its sample (EST-C043)
 *   MX_UNITY    the dry path is 0.7 (−3.1 dB), so fully dry it is quieter (EST-C044)
 *   MX_CEILING  the output is clamped at ±0.8 (−1.9 dBFS), and nothing says it limits (EST-C045)
 */
#include "est_rt.h"

#ifndef FIXTURE_ID
#define FIXTURE_ID "org.cyber.est.addcheck-mix"
#define FIXTURE_NAME "Add Check Mix"
#endif

enum { PARAM_GAIN = 0, PARAM_MIX = 1, PARAM_COUNT = 2 };
#define GAIN_MIN -24.0
#define GAIN_MAX 12.0
#define STATE_MAGIC 0x584d4341u /* "ACMX" */

typedef struct {
   clap_plugin_t plugin;
   const clap_host_t *host;
   double sample_rate;
   double gain_db, mix;
   double gain_now, mix_now, smooth, lp_coef;
   double lp[2];
} mix_t;

static const char *const features[] = { CLAP_PLUGIN_FEATURE_AUDIO_EFFECT, CLAP_PLUGIN_FEATURE_FILTER, CLAP_PLUGIN_FEATURE_STEREO, 0 };

static const clap_plugin_descriptor_t descriptor = {
   .clap_version = CLAP_VERSION_INIT,
   .id = FIXTURE_ID,
   .name = FIXTURE_NAME,
   .vendor = "Cyber",
   .url = "",
   .manual_url = "",
   .support_url = "",
   .version = "1.0.0",
   .description = "The add-time checks' signal fixture: a gain and a mix round a low-pass.",
   .features = features,
};

static double gain_target(const mix_t *s) { return est_db_to_lin(s->gain_db); }

static void set_param(mix_t *s, clap_id id, double v) {
   if (id == PARAM_GAIN) s->gain_db = v < GAIN_MIN ? GAIN_MIN : v > GAIN_MAX ? GAIN_MAX : v;
   else if (id == PARAM_MIX) s->mix = v < 0.0 ? 0.0 : v > 100.0 ? 100.0 : v;
#if defined(MX_ZIPPER)
   s->gain_now = gain_target(s); /* the fault: the new gain is in the sound at once */
#endif
}

/* --- clap.params --- */

static uint32_t params_count(const clap_plugin_t *p) { (void)p; return PARAM_COUNT; }

static bool params_get_info(const clap_plugin_t *p, uint32_t index, clap_param_info_t *info) {
   (void)p;
   memset(info, 0, sizeof(*info));
   if (index == PARAM_GAIN) {
      info->id = PARAM_GAIN;
      info->flags = CLAP_PARAM_IS_AUTOMATABLE;
      est_strcpy(info->name, "Gain", sizeof(info->name));
      info->min_value = GAIN_MIN;
      info->max_value = GAIN_MAX;
      info->default_value = 0.0;
      return true;
   }
   if (index == PARAM_MIX) {
      info->id = PARAM_MIX;
      info->flags = CLAP_PARAM_IS_AUTOMATABLE;
      est_strcpy(info->name, "Mix", sizeof(info->name));
      info->min_value = 0.0;
      info->max_value = 100.0;
      info->default_value = 100.0;
      return true;
   }
   return false;
}

static bool params_get_value(const clap_plugin_t *p, clap_id id, double *out) {
   const mix_t *s = (const mix_t *)p->plugin_data;
   if (id == PARAM_GAIN) { *out = s->gain_db; return true; }
   if (id == PARAM_MIX) { *out = s->mix; return true; }
   return false;
}

static bool params_value_to_text(const clap_plugin_t *p, clap_id id, double v, char *out, uint32_t cap) {
   (void)p;
   if (id == PARAM_GAIN) { est_format(out, cap, v, "dB"); return true; }
   if (id == PARAM_MIX) { est_format(out, cap, v, "%"); return true; }
   return false;
}

static bool params_text_to_value(const clap_plugin_t *p, clap_id id, const char *text, double *out) {
   (void)p;
   return (id == PARAM_GAIN || id == PARAM_MIX) && est_parse(text, out);
}

static void handle_event(mix_t *s, const clap_event_header_t *h) {
   if (h && h->space_id == CLAP_CORE_EVENT_SPACE_ID && h->type == CLAP_EVENT_PARAM_VALUE) {
      const clap_event_param_value_t *e = (const clap_event_param_value_t *)h;
      set_param(s, e->param_id, e->value);
   }
}

static void params_flush(const clap_plugin_t *p, const clap_input_events_t *in, const clap_output_events_t *out) {
   (void)out;
   uint32_t n = in->size(in);
   for (uint32_t i = 0; i < n; i++) handle_event((mix_t *)p->plugin_data, in->get(in, i));
}

static const clap_plugin_params_t ext_params = {
   .count = params_count,
   .get_info = params_get_info,
   .get_value = params_get_value,
   .value_to_text = params_value_to_text,
   .text_to_value = params_text_to_value,
   .flush = params_flush,
};

/* --- clap.state --- */

static bool state_save(const clap_plugin_t *p, const clap_ostream_t *st) {
   const mix_t *s = (const mix_t *)p->plugin_data;
   uint32_t head[2] = { STATE_MAGIC, 1 };
   double body[2] = { s->gain_db, s->mix };
   return est_write_all(st, head, sizeof(head)) && est_write_all(st, body, sizeof(body));
}

static bool state_load(const clap_plugin_t *p, const clap_istream_t *st) {
   mix_t *s = (mix_t *)p->plugin_data;
   uint32_t head[2];
   double body[2];
   if (!est_read_all(st, head, sizeof(head)) || head[0] != STATE_MAGIC || head[1] != 1) return false;
   if (!est_read_all(st, body, sizeof(body))) return false;
   set_param(s, PARAM_GAIN, body[0]);
   set_param(s, PARAM_MIX, body[1]);
   return true;
}

static const clap_plugin_state_t ext_state = { .save = state_save, .load = state_load };

/* --- clap.latency, clap.audio-ports --- */

static uint32_t latency_get(const clap_plugin_t *p) { (void)p; return 0; }
static const clap_plugin_latency_t ext_latency = { .get = latency_get };

static uint32_t ports_count(const clap_plugin_t *p, bool is_input) { (void)p; (void)is_input; return 1; }
static bool ports_get(const clap_plugin_t *p, uint32_t index, bool is_input, clap_audio_port_info_t *info) {
   (void)p;
   if (index != 0) return false;
   memset(info, 0, sizeof(*info));
   info->id = 0;
   est_strcpy(info->name, is_input ? "In" : "Out", sizeof(info->name));
   info->flags = CLAP_AUDIO_PORT_IS_MAIN;
   info->channel_count = 2;
   info->port_type = CLAP_PORT_STEREO;
   info->in_place_pair = CLAP_INVALID_ID;
   return true;
}
static const clap_plugin_audio_ports_t ext_ports = { .count = ports_count, .get = ports_get };

/* --- The plugin --- */

static bool plugin_init(const clap_plugin_t *p) {
   mix_t *s = (mix_t *)p->plugin_data;
   s->gain_db = 0.0;
   s->mix = 100.0;
   return true;
}

static void plugin_destroy(const clap_plugin_t *p) { free(p->plugin_data); }

static bool plugin_activate(const clap_plugin_t *p, double sr, uint32_t min_frames, uint32_t max_frames) {
   (void)min_frames; (void)max_frames;
   mix_t *s = (mix_t *)p->plugin_data;
   s->sample_rate = sr;
   s->smooth = 1.0 - est_exp(-1.0 / (0.01 * sr)); /* a 10 ms one-pole on every control */
   s->lp_coef = 1.0 - est_exp(-2.0 * EST_PI * 4000.0 / sr);
   s->gain_now = gain_target(s);
   s->mix_now = s->mix / 100.0;
   s->lp[0] = s->lp[1] = 0.0;
   return true;
}

static void plugin_deactivate(const clap_plugin_t *p) { (void)p; }
static bool plugin_start(const clap_plugin_t *p) { (void)p; return true; }
static void plugin_stop(const clap_plugin_t *p) { (void)p; }
static void plugin_reset(const clap_plugin_t *p) { mix_t *s = (mix_t *)p->plugin_data; s->lp[0] = s->lp[1] = 0.0; }

static void render(mix_t *s, const clap_audio_buffer_t *in, const clap_audio_buffer_t *out, uint32_t from, uint32_t to) {
   uint32_t chans = out->channel_count < 2 ? out->channel_count : 2;
   double m_target = s->mix / 100.0;
#if !defined(MX_ZIPPER)
   double g_target = gain_target(s);
#endif
   for (uint32_t i = from; i < to; i++) {
#if !defined(MX_ZIPPER)
      s->gain_now += (g_target - s->gain_now) * s->smooth;
#endif
      s->mix_now += (m_target - s->mix_now) * s->smooth;
      for (uint32_t c = 0; c < chans; c++) {
         double x = in->data32[c < in->channel_count ? c : 0][i];
         double w = x * s->gain_now;
#if defined(MX_ALIAS)
         w = w + 0.3 * w * w * w; /* the fault: a shaper at the plain rate */
         if (w > 2.0) w = 2.0; else if (w < -2.0) w = -2.0; /* (bounded at +6 dBFS, so the install's +18 dBFS limit never sees it) */
#endif
         s->lp[c] += (w - s->lp[c]) * s->lp_coef;
         if (s->lp[c] < 1e-20 && s->lp[c] > -1e-20) s->lp[c] = 0.0; /* never subnormal in silence (EST-C027) */
         double dry = x;
#if defined(MX_UNITY)
         dry *= 0.7; /* the fault: the dry path is not unity */
#endif
         double y = dry * (1.0 - s->mix_now) + s->lp[c] * s->mix_now;
#if defined(MX_CEILING)
         if (y > 0.8) y = 0.8; else if (y < -0.8) y = -0.8; /* the fault: a clamp below full scale */
#endif
         out->data32[c][i] = (float)y;
      }
   }
}

static clap_process_status plugin_process(const clap_plugin_t *p, const clap_process_t *proc) {
   mix_t *s = (mix_t *)p->plugin_data;
   if (proc->audio_inputs_count < 1 || proc->audio_outputs_count < 1) return CLAP_PROCESS_ERROR;
   const clap_audio_buffer_t *in = &proc->audio_inputs[0];
   const clap_audio_buffer_t *out = &proc->audio_outputs[0];
   uint32_t n = proc->frames_count, at = 0;
   uint32_t count = proc->in_events->size(proc->in_events);
#if defined(MX_EVENTS)
   /* the fault: every event first, then the whole block */
   for (uint32_t k = 0; k < count; k++) handle_event(s, proc->in_events->get(proc->in_events, k));
   render(s, in, out, 0, n);
   (void)at;
#else
   /* Sample-accurate: each event applies from its own sample. */
   for (uint32_t k = 0; k <= count; k++) {
      const clap_event_header_t *h = k < count ? proc->in_events->get(proc->in_events, k) : 0;
      uint32_t until = h ? (h->time < n ? h->time : n) : n;
      if (until > at) { render(s, in, out, at, until); at = until; }
      if (h) handle_event(s, h);
   }
#endif
   for (uint32_t c = 2; c < out->channel_count; c++) memset(out->data32[c], 0, n * sizeof(float));
   return CLAP_PROCESS_CONTINUE;
}

static const void *plugin_get_extension(const clap_plugin_t *p, const char *id) {
   (void)p;
   if (est_streq(id, CLAP_EXT_PARAMS)) return &ext_params;
   if (est_streq(id, CLAP_EXT_STATE)) return &ext_state;
   if (est_streq(id, CLAP_EXT_LATENCY)) return &ext_latency;
   if (est_streq(id, CLAP_EXT_AUDIO_PORTS)) return &ext_ports;
   return 0;
}

static void plugin_on_main_thread(const clap_plugin_t *p) { (void)p; }

/* --- The factory and the entry --- */

static uint32_t factory_count(const clap_plugin_factory_t *f) { (void)f; return 1; }
static const clap_plugin_descriptor_t *factory_descriptor(const clap_plugin_factory_t *f, uint32_t i) { (void)f; return i == 0 ? &descriptor : 0; }

static const clap_plugin_t *factory_create(const clap_plugin_factory_t *f, const clap_host_t *host, const char *id) {
   (void)f;
   if (!clap_version_is_compatible(host->clap_version) || !est_streq(id, descriptor.id)) return 0;
   mix_t *s = (mix_t *)malloc(sizeof(mix_t));
   if (!s) return 0;
   memset(s, 0, sizeof(*s));
   s->host = host;
   s->plugin.desc = &descriptor;
   s->plugin.plugin_data = s;
   s->plugin.init = plugin_init;
   s->plugin.destroy = plugin_destroy;
   s->plugin.activate = plugin_activate;
   s->plugin.deactivate = plugin_deactivate;
   s->plugin.start_processing = plugin_start;
   s->plugin.stop_processing = plugin_stop;
   s->plugin.reset = plugin_reset;
   s->plugin.process = plugin_process;
   s->plugin.get_extension = plugin_get_extension;
   s->plugin.on_main_thread = plugin_on_main_thread;
   return &s->plugin;
}

static const clap_plugin_factory_t factory = {
   .get_plugin_count = factory_count,
   .get_plugin_descriptor = factory_descriptor,
   .create_plugin = factory_create,
};

static bool entry_init(const char *path) { (void)path; return true; }
static void entry_deinit(void) {}
static const void *entry_get_factory(const char *id) { return est_streq(id, CLAP_PLUGIN_FACTORY_ID) ? &factory : 0; }

CLAP_EXPORT const clap_plugin_entry_t clap_entry = {
   .clap_version = CLAP_VERSION_INIT,
   .init = entry_init,
   .deinit = entry_deinit,
   .get_factory = entry_get_factory,
};
