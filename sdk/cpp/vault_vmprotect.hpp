// Vault + VMProtect markers · v1.0.0
// Compiles to no-ops unless a legitimate VMProtectSDK.h is on the include path.
#pragma once

#if defined(__has_include)
#if __has_include("VMProtectSDK.h")
#include "VMProtectSDK.h"
#define VAULT_VMP_PRESENT 1
#endif
#endif

#ifndef VAULT_VMP_PRESENT
#define VAULT_VMP_PRESENT 0
#define VAULT_VMP_BEGIN(name) ((void)0)
#define VAULT_VMP_MUTATE(name) ((void)0)
#define VAULT_VMP_ULTRA(name) ((void)0)
#define VAULT_VMP_END() ((void)0)
#else
#define VAULT_VMP_BEGIN(name) VMProtectBeginVirtualization(name)
#define VAULT_VMP_MUTATE(name) VMProtectBeginMutation(name)
#define VAULT_VMP_ULTRA(name) VMProtectBeginUltra(name)
#define VAULT_VMP_END() VMProtectEnd()
#endif
