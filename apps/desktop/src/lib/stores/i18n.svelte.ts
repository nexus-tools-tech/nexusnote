/**
 * Reactive i18n tick — bumps when locale messages are loaded or reloaded.
 * Components that call t() should read getI18nTick() in $derived to re-render.
 */

import { onLocaleChange } from '@nexus-note/i18n';

let localeTick = $state(0);

onLocaleChange(() => {
  localeTick++;
});

export function getI18nTick(): number {
  return localeTick;
}
