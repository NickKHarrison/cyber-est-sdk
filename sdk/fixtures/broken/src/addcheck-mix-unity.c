/*
 * A planted fault for the add-time checks (1.1007): the signal fixture with MX_UNITY (addcheck-mix.c says what it breaks).
 */
#define FIXTURE_ID "org.cyber.est.addcheck-mix-unity"
#define FIXTURE_NAME "Add Check Mix (unity)"
#define MX_UNITY
#include "addcheck-mix.c"
