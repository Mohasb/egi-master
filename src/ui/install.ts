/**
 * «Instalar como app»: el navegador avisa (beforeinstallprompt, Chrome/Edge en Android y escritorio)
 * y guardamos el aviso para lanzarlo desde Ajustes. En iPhone no existe: se explica a mano.
 */
interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferred: InstallPromptEvent | null = null;
let installed = false;

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as InstallPromptEvent;
  });
  window.addEventListener('appinstalled', () => {
    installed = true;
    deferred = null;
  });
}

export type InstallState = 'installed' | 'ready' | 'ios' | 'none';

export function installState(): InstallState {
  if (typeof window === 'undefined') return 'none';
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  if (installed || standalone) return 'installed';
  if (deferred) return 'ready';
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
  return 'none';
}

/** Lanza la ventana del navegador para instalar. Devuelve true si el jugador acepta. */
export async function promptInstall(): Promise<boolean> {
  if (!deferred) return false;
  const d = deferred;
  deferred = null;
  await d.prompt();
  const r = await d.userChoice;
  if (r.outcome === 'accepted') installed = true;
  return r.outcome === 'accepted';
}
