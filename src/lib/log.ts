// Debug and info logs show in development, or in a release build made with EXPO_PUBLIC_DEBUG_LOGS=1.
// Warnings and errors always show. Read them in the Metro terminal, or with `adb logcat` / the Xcode console.
const verbose = __DEV__ || process.env.EXPO_PUBLIC_DEBUG_LOGS === '1';

export function createLogger(scope: string) {
  const tag = `[${scope}]`;
  return {
    debug: (...args: unknown[]) => verbose && console.debug(tag, ...args),
    info: (...args: unknown[]) => verbose && console.info(tag, ...args),
    warn: (...args: unknown[]) => console.warn(tag, ...args),
    error: (...args: unknown[]) => console.error(tag, ...args),
  };
}

const log = createLogger('crash');

// Uncaught JavaScript errors are logged with the same tags before React Native's own handler runs (it shows the red screen or closes the app).
// The browser reports them itself, so this is iOS/Android only.
export function logUncaughtErrors() {
  if (typeof ErrorUtils === 'undefined') return;
  const previous = ErrorUtils.getGlobalHandler();
  ErrorUtils.setGlobalHandler((error, isFatal) => {
    log.error(isFatal ? 'Fatal error' : 'Uncaught error', error);
    previous(error, isFatal);
  });
}
