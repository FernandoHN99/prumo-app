"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect } from "react";

import { POSITION_MEMORY_COOKIE, serializePositionMemory } from "@/components/product/position-memory";

// A página do ativo grava onde o usuário está; a lista de Posições apaga. O
// cookie é de sessão: vale enquanto o navegador estiver aberto, como a pilha de
// uma aba. Quem lê é o menu (`AppFrame`), no servidor.

/** Na página do ativo: guarda o endereço, com a competência e os filtros de volta. */
export function RememberPosition({ userId, label }: { userId: string; label: string }) {
  const pathname = usePathname();
  const query = useSearchParams().toString();

  useEffect(() => {
    const memory = {
      userId,
      label,
      month: new URLSearchParams(query).get("mes"),
      href: query ? `${pathname}?${query}` : pathname,
    };

    document.cookie = `${POSITION_MEMORY_COOKIE}=${serializePositionMemory(memory)}; path=/; samesite=lax`;
  }, [userId, label, pathname, query]);

  return null;
}

/** Na lista de Posições: o usuário voltou à lista, então não há ativo a lembrar. */
export function ForgetPosition() {
  useEffect(() => {
    document.cookie = `${POSITION_MEMORY_COOKIE}=; path=/; max-age=0; samesite=lax`;
  }, []);

  return null;
}
