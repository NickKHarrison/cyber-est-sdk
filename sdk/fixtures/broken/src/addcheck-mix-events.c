/*
 * A planted fault for the add-time checks (1.1007): the signal fixture with MX_EVENTS (addcheck-mix.c says what it breaks).
 */
#define FIXTURE_ID "org.cyber.est.addcheck-mix-events"
#define FIXTURE_NAME "Add Check Mix (events)"
#define MX_EVENTS
#include "addcheck-mix.c"
