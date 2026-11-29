// Vault + Themida markers · v1.0.0
// Compiles to no-ops unless a legitimate ThemidaSDK.h is on the include path.
// Use Themida OR VMProtect on a build. Never stack both protectors.
#pragma once

#if defined(__has_include)
#if __has_include("ThemidaSDK.h")
#include "ThemidaSDK.h"
#define VAULT_THEMIDA_PRESENT 1
#endif
#endif

#ifndef VAULT_THEMIDA_PRESENT
#define VAULT_THEMIDA_PRESENT 0
#define VAULT_THEMIDA_BEGIN() ((void)0)
#define VAULT_THEMIDA_END() ((void)0)
#define VAULT_THEMIDA_MUTATE_BEGIN() ((void)0)
#define VAULT_THEMIDA_MUTATE_END() ((void)0)
#define VAULT_THEMIDA_STR_BEGIN() ((void)0)
#define VAULT_THEMIDA_STR_END() ((void)0)
#else
#define VAULT_THEMIDA_BEGIN() VM_START
#define VAULT_THEMIDA_END() VM_END
#define VAULT_THEMIDA_MUTATE_BEGIN() MUTATE_START
#define VAULT_THEMIDA_MUTATE_END() MUTATE_END
#define VAULT_THEMIDA_STR_BEGIN() STR_ENCRYPT_START
#define VAULT_THEMIDA_STR_END() STR_ENCRYPT_END
#endif
