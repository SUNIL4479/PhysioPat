import { useEffect, useRef, useState } from 'react';

type GoogleCredentialResponse = { credential: string };

const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;

export function GoogleSignInButton({
  onCredential,
  disabled,
}: {
  onCredential: (credential: string) => void;
  disabled?: boolean;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const callbackRef = useRef(onCredential);
  const [ready, setReady] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    callbackRef.current = onCredential;
  }, [onCredential]);

  useEffect(() => {
    if (!clientId) return;

    const checkReady = () => {
      const id = window.google?.accounts?.id;
      if (typeof id?.initialize === 'function' && typeof id.renderButton === 'function') {
        setReady(true);
        return true;
      }
      return false;
    };

    if (checkReady()) return;

    let script = document.getElementById('google-gsi-client') as HTMLScriptElement | null;
    if (!script) {
      script = document.createElement('script');
      script.id = 'google-gsi-client';
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      script.onerror = () => setLoadFailed(true);
      document.head.appendChild(script);
    }

    const interval = window.setInterval(() => {
      if (checkReady()) window.clearInterval(interval);
    }, 100);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    if (!ready || !clientId || !containerRef.current) return;
    const id = window.google?.accounts?.id;
    if (!id || typeof id.initialize !== 'function' || typeof id.renderButton !== 'function') return;

    id.initialize({
      client_id: clientId,
      callback: (response) => callbackRef.current(response.credential),
      use_one_tap: false,
    });
    id.renderButton(containerRef.current, {
      theme: 'outline',
      size: 'large',
      width: 320,
      text: 'signin_with',
      shape: 'rectangular',
      ux_mode: 'popup',
    });
  }, [ready, disabled]);

  if (!clientId) {
    return <p className="text-[11px] text-slate-500">Google sign-in requires VITE_GOOGLE_CLIENT_ID.</p>;
  }

  if (loadFailed) {
    return <p className="text-[11px] text-rose-700">Google sign-in could not load. Please try again later.</p>;
  }

  return (
    <div className="flex justify-center">
      <div ref={containerRef} className={disabled ? 'pointer-events-none opacity-50' : ''} />
    </div>
  );
}
