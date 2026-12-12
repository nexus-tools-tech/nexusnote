/**
 * Promise-based state for the themed "set default app" prompt on close.
 */

let open = $state(false);
let resolver: ((setDefault: boolean) => void) | null = null;

export function isDefaultHandlerPromptOpen(): boolean {
  return open;
}

/** Show the in-app prompt; resolves true when user chooses "Set as default". */
export function promptDefaultHandler(): Promise<boolean> {
  return new Promise((resolve) => {
    resolver = resolve;
    open = true;
  });
}

export function resolveDefaultHandler(setDefault: boolean): void {
  open = false;
  const done = resolver;
  resolver = null;
  done?.(setDefault);
}
