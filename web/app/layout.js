import './globals.css';

export const metadata = {
  title: 'Kaze Rush',
  description: 'Skate the coast road, throw flips, kick spirits, race your friends. Peer-to-peer, no accounts.',
};

// viewportFit: the page reaches under a phone's notch, and the styles keep everything that matters clear of it.
export const viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover' };

// What the page may load and talk to. Scripts and styles only from this site; connections only to this site and to
// secure WebSocket relays (used to introduce players to each other). Left off in development, where Next.js needs eval.
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "connect-src 'self' data: blob: wss:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join('; ');

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <head>
        {process.env.NODE_ENV === 'production' ? <meta httpEquiv="Content-Security-Policy" content={CSP} /> : null}
        <meta name="referrer" content="no-referrer" />
      </head>
      <body>{children}</body>
    </html>
  );
}
