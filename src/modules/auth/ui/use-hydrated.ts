import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/**
 * `false` no HTML do servidor e durante a hidratação; `true` quando o React assume a página. Os formulários
 * de senha usam para manter o botão de envio desabilitado até lá: antes disso o `onSubmit` ainda não existe e
 * o envio seria do navegador, não do app.
 */
export function useHydrated() {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}
