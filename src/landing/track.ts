// Google Analytics for the public pages only (/ and /demo/), set up without cookies:
// consent for analytics and ad storage stays "denied", so GA sends cookieless pings and stores
// nothing on the device. The app at /app never calls initAnalytics.

export const GA_ID = 'G-1FXFN1QNGG';

export type TrackEvent =
  | 'demo_click'     // landing: Try the demo
  | 'form_open'      // landing: I'd use this
  | 'form_sent'      // landing: the interest form was sent (pay_model, would_use)
  | 'demo_start'     // demo: Start the demo (plan)
  | 'demo_finish'    // demo: reached the Done screen (plan)
  | 'demo_interest'; // demo: I'd use this on the Done screen (plan)

type Gtag = (...args: unknown[]) => void;
declare global { interface Window { dataLayer?: unknown[]; gtag?: Gtag } }

let ready = false;

export function initAnalytics(pageParams: Record<string, string> = {}) {
  if (ready) return;
  ready = true;
  window.dataLayer = window.dataLayer || [];
  // gtag.js reads the arguments object itself, so this must stay a plain function
  window.gtag = function gtag() { window.dataLayer!.push(arguments); } as Gtag;
  window.gtag('consent', 'default', {
    analytics_storage: 'denied', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied',
  });
  window.gtag('js', new Date());
  window.gtag('config', GA_ID, { allow_google_signals: false, allow_ad_personalization_signals: false, ...pageParams });
  const s = document.createElement('script');
  s.async = true;
  s.src = `https://www.googletagmanager.com/gtag/js?id=${GA_ID}`;
  document.head.appendChild(s);
}

export function track(e: TrackEvent, params: Record<string, string> = {}) {
  if (!ready || !window.gtag) return;
  window.gtag('event', e, { ...params, transport_type: 'beacon' });
}
