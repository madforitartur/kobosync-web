"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";

/**
 * Na app instalada no iPhone (modo ecrã inteiro) o Safari não oferece o gesto de "deslizar para a direita para voltar".
 * Reproduz-o: um deslize horizontal a começar na margem esquerda do ecrã volta à página anterior.
 * Não atua na biblioteca (raiz) nem no leitor, onde o deslize já serve para passar páginas.
 */
export function SwipeBack() {
  const router = useRouter();
  const path = usePathname();
  useEffect(() => {
    const standalone = (navigator as unknown as { standalone?: boolean }).standalone === true || window.matchMedia("(display-mode: standalone)").matches;
    const ios = /iPhone|iPad|iPod/i.test(navigator.userAgent);
    if (!standalone || !ios || path === "/" || path.startsWith("/read") || path === "/login") return;
    let start: { x: number; y: number } | null = null;
    const onStart = (e: TouchEvent) => {
      const t = e.touches[0];
      start = e.touches.length === 1 && t.clientX <= 28 ? { x: t.clientX, y: t.clientY } : null;
    };
    const onEnd = (e: TouchEvent) => {
      if (!start) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - start.x, dy = Math.abs(t.clientY - start.y);
      start = null;
      if (dx > 80 && dy < dx / 2) router.back();
    };
    window.addEventListener("touchstart", onStart, { passive: true });
    window.addEventListener("touchend", onEnd, { passive: true });
    return () => { window.removeEventListener("touchstart", onStart); window.removeEventListener("touchend", onEnd); };
  }, [path, router]);
  return null;
}
