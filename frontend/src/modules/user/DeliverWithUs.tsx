import { useNavigate } from "react-router-dom";

// Play Store listing for the VruMarket delivery partner app.
const DELIVERY_APP_PLAY_STORE_URL =
  "https://play.google.com/store/apps/details?id=com.vrumarket.delivery&pcampaignid=web_share";

// App Store listing for the VruMarket delivery partner app.
const DELIVERY_APP_APP_STORE_URL =
  "https://apps.apple.com/in/app/vrumarket-delivery/id6780848003";

const HIGHLIGHTS = [
  {
    title: "Earn on your own schedule",
    body: "Go online whenever it suits you. Take the orders you want, pause when you need a break, and work the hours that fit around your day.",
  },
  {
    title: "Paid out every week",
    body: "Earnings for every delivery, plus distance pay and surge during busy hours. Your balance is always visible in the app and settled weekly.",
  },
  {
    title: "Short, local trips",
    body: "Orders come from stores near you, so most runs are a few kilometres at most. No long hauls, no waiting around at pickup.",
  },
  {
    title: "Guided navigation",
    body: "The app hands you the pickup, the route and the drop in one flow, with customer contact and delivery OTP built in.",
  },
];

const STEPS = [
  {
    title: "Sign up",
    body: "Register with your phone number and basic details. It takes a couple of minutes.",
  },
  {
    title: "Upload documents",
    body: "Add your ID, driving licence and vehicle papers so we can verify you.",
  },
  {
    title: "Get verified",
    body: "Our team reviews your documents and activates your partner account.",
  },
  {
    title: "Start delivering",
    body: "Go online in the app, accept your first order and start earning.",
  },
];

const REQUIREMENTS = [
  "18 years or older",
  "A two-wheeler with valid registration",
  "Valid driving licence and vehicle insurance",
  "Government ID and a bank account",
  "An Android smartphone with a working data plan",
];

function ScooterIllustration() {
  return (
    <svg
      viewBox="0 0 420 300"
      className="w-full h-auto"
      role="img"
      aria-label="Delivery partner on a scooter with a parcel">
      {/* Road */}
      <ellipse cx="210" cy="258" rx="180" ry="16" fill="#00000010" />

      {/* Phone with map, behind the scooter */}
      <rect x="276" y="52" width="104" height="186" rx="16" fill="#1f2937" />
      <rect x="283" y="62" width="90" height="166" rx="10" fill="#eef2f7" />
      <path
        d="M292 196c22-6 14-38 34-46s16-44 38-50"
        stroke="#ef4444"
        strokeWidth="3.5"
        strokeDasharray="7 6"
        fill="none"
        strokeLinecap="round"
      />
      <circle cx="292" cy="196" r="6" fill="#ef4444" />
      <path
        d="M364 92a9 9 0 10-18 0c0 7 9 16 9 16s9-9 9-16z"
        fill="#ef4444"
      />

      {/* Scooter body */}
      <path
        d="M120 206h58l16-54h26l-10 54h18"
        stroke="#f59e0b"
        strokeWidth="14"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
      <rect x="150" y="138" width="56" height="26" rx="10" fill="#fbbf24" />
      <path
        d="M196 150h36"
        stroke="#374151"
        strokeWidth="8"
        strokeLinecap="round"
      />

      {/* Delivery box */}
      <rect x="96" y="150" width="56" height="50" rx="8" fill="#ef4444" />
      <path d="M124 150v50M96 174h56" stroke="#ffffff" strokeWidth="4" />

      {/* Wheels */}
      <circle cx="120" cy="212" r="34" fill="#1f2937" />
      <circle cx="120" cy="212" r="15" fill="#e5e7eb" />
      <circle cx="232" cy="212" r="34" fill="#1f2937" />
      <circle cx="232" cy="212" r="15" fill="#e5e7eb" />

      {/* Rider */}
      <circle cx="214" cy="84" r="20" fill="#f8b48a" />
      <path
        d="M194 80a20 20 0 0140 0z"
        fill="#ef4444"
      />
      <path
        d="M198 108h34c12 0 20 10 20 22v34h-74v-34c0-12 8-22 20-22z"
        fill="#ef4444"
      />
      <rect x="236" y="130" width="40" height="34" rx="5" fill="#d9a066" />
      <path d="M256 130v34M236 147h40" stroke="#b9823f" strokeWidth="3" />
    </svg>
  );
}

export default function DeliverWithUs() {
  const navigate = useNavigate();

  return (
    <div className="bg-white min-h-screen pt-[var(--status-bar-inset)] pb-24 md:pb-0">
      {/* Hero */}
      <section className="bg-gradient-to-b from-neutral-50 to-white border-b border-neutral-100">
        <div className="max-w-6xl mx-auto px-4 md:px-8 py-10 md:py-16 grid md:grid-cols-2 gap-8 md:gap-12 items-center">
          <div>
            <span className="inline-block text-[11px] font-black uppercase tracking-widest text-red-500 bg-red-50 px-3 py-1.5 rounded-full mb-4">
              VruMarket Delivery
            </span>
            <h1 className="text-4xl md:text-6xl font-black text-neutral-800 leading-[1.05] tracking-tight">
              Delivery
              <span className="block text-neutral-400">Partner</span>
            </h1>
            <p className="mt-4 text-sm md:text-base text-neutral-600 leading-relaxed max-w-md">
              Deliver orders from stores around you and get paid for every trip.
              Choose your own hours, track your earnings in real time, and get
              support from our team whenever you need it.
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => navigate("/delivery/signup")}
                className="bg-red-500 hover:bg-red-600 text-white font-bold text-sm md:text-base px-7 py-3 rounded-full transition-colors active:scale-95">
                Become a partner
              </button>
              <button
                type="button"
                onClick={() => navigate("/delivery/login")}
                className="border border-neutral-300 hover:border-neutral-400 text-neutral-800 font-bold text-sm md:text-base px-7 py-3 rounded-full transition-colors active:scale-95">
                Partner login
              </button>
            </div>
          </div>

          <div className="order-first md:order-last">
            <ScooterIllustration />
          </div>
        </div>
      </section>

      {/* Why partner with us */}
      <section className="max-w-6xl mx-auto px-4 md:px-8 py-10 md:py-16">
        <h2 className="text-2xl md:text-3xl font-black text-neutral-800 tracking-tight">
          Why deliver with VruMarket
        </h2>
        <div className="mt-6 grid sm:grid-cols-2 gap-4 md:gap-5">
          {HIGHLIGHTS.map((item) => (
            <div
              key={item.title}
              className="rounded-2xl border border-neutral-200 p-5 md:p-6 hover:border-neutral-300 transition-colors">
              <h3 className="text-base md:text-lg font-bold text-neutral-800">
                {item.title}
              </h3>
              <p className="mt-2 text-sm text-neutral-600 leading-relaxed">
                {item.body}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* How it works */}
      <section className="bg-neutral-50 border-y border-neutral-100">
        <div className="max-w-6xl mx-auto px-4 md:px-8 py-10 md:py-16">
          <h2 className="text-2xl md:text-3xl font-black text-neutral-800 tracking-tight">
            How to get started
          </h2>
          <ol className="mt-6 grid sm:grid-cols-2 lg:grid-cols-4 gap-4 md:gap-5">
            {STEPS.map((step, index) => (
              <li
                key={step.title}
                className="bg-white rounded-2xl border border-neutral-200 p-5">
                <span className="w-9 h-9 rounded-full bg-red-500 text-white font-black text-sm flex items-center justify-center">
                  {index + 1}
                </span>
                <h3 className="mt-4 text-base font-bold text-neutral-800">
                  {step.title}
                </h3>
                <p className="mt-1.5 text-sm text-neutral-600 leading-relaxed">
                  {step.body}
                </p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Requirements + app download */}
      <section className="max-w-6xl mx-auto px-4 md:px-8 py-10 md:py-16 grid md:grid-cols-2 gap-8 md:gap-12">
        <div>
          <h2 className="text-2xl md:text-3xl font-black text-neutral-800 tracking-tight">
            What you need
          </h2>
          <ul className="mt-5 space-y-3">
            {REQUIREMENTS.map((requirement) => (
              <li key={requirement} className="flex items-start gap-3">
                <span className="mt-0.5 w-5 h-5 rounded-full bg-green-100 text-green-600 flex items-center justify-center flex-shrink-0">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M4 12l6 6L20 6" />
                  </svg>
                </span>
                <span className="text-sm text-neutral-700 leading-relaxed">
                  {requirement}
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-3xl bg-neutral-900 text-white p-6 md:p-8 flex flex-col justify-center">
          <h2 className="text-xl md:text-2xl font-black tracking-tight">
            Get the partner app
          </h2>
          <p className="mt-2 text-sm text-neutral-300 leading-relaxed">
            Orders, navigation, delivery OTP and your earnings — all in the
            VruMarket Delivery app, on Android and iPhone.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
          <a
            href={DELIVERY_APP_PLAY_STORE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-3 bg-white text-neutral-900 rounded-2xl px-5 py-3 font-bold w-fit hover:bg-neutral-100 transition-colors active:scale-95">
            <svg width="22" height="24" viewBox="0 0 512 512" aria-hidden="true" className="flex-shrink-0">
              <path fill="#00D7FE" d="M47.1 9.4C37.4 14.6 31 25.3 31 38.8v434.4c0 13.5 6.4 24.2 16.1 29.4l2.5 1.3L293 261.8v-11.6L49.6 8.1l-2.5 1.3z" />
              <path fill="#FFBC00" d="m374.3 343-81.3-81.2v-11.6L374.4 169l1.8 1.1 96.3 54.7c27.5 15.6 27.5 41.2 0 56.9L376.2 342l-1.9 1z" />
              <path fill="#FF3A44" d="M376.2 342 293 256 47.1 502.6c9.1 9.6 24 10.8 40.9 1.2L376.2 342z" />
              <path fill="#00F076" d="M376.2 170 88 6.2C71.1-3.4 56.2-2.2 47.1 7.4L293 256l83.2-86z" />
            </svg>
            <span className="text-left leading-tight">
              <span className="block text-[10px] font-semibold text-neutral-500 uppercase tracking-wider">
                Get it on
              </span>
              Google Play
            </span>
          </a>

          <a
            href={DELIVERY_APP_APP_STORE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-3 bg-white text-neutral-900 rounded-2xl px-5 py-3 font-bold w-fit hover:bg-neutral-100 transition-colors active:scale-95">
            <svg width="22" height="24" viewBox="0 0 24 24" fill="#000000" aria-hidden="true" className="flex-shrink-0">
              <path d="M17.05 12.77c-.03-2.73 2.23-4.04 2.33-4.1-1.27-1.86-3.25-2.11-3.95-2.14-1.68-.17-3.28 1-4.13 1-.85 0-2.16-.98-3.56-.95-1.83.03-3.52 1.06-4.46 2.7-1.9 3.3-.49 8.19 1.37 10.87.91 1.31 1.99 2.78 3.41 2.73 1.37-.06 1.89-.88 3.54-.88 1.65 0 2.12.88 3.56.85 1.47-.02 2.4-1.33 3.3-2.65 1.04-1.52 1.47-2.99 1.49-3.07-.03-.01-2.86-1.1-2.9-4.36zM14.38 4.6c.75-.91 1.26-2.17 1.12-3.43-1.08.04-2.39.72-3.17 1.63-.7.8-1.31 2.09-1.15 3.32 1.21.09 2.44-.61 3.2-1.52z" />
            </svg>
            <span className="text-left leading-tight">
              <span className="block text-[10px] font-semibold text-neutral-500 uppercase tracking-wider">
                Download on the
              </span>
              App Store
            </span>
          </a>
          </div>
        </div>
      </section>

      {/* Closing call to action */}
      <section className="border-t border-neutral-100">
        <div className="max-w-6xl mx-auto px-4 md:px-8 py-10 md:py-14 text-center">
          <h2 className="text-2xl md:text-3xl font-black text-neutral-800 tracking-tight">
            Ready to start earning?
          </h2>
          <p className="mt-2 text-sm md:text-base text-neutral-600">
            Sign up today and start delivering as soon as you're verified.
          </p>
          <button
            type="button"
            onClick={() => navigate("/delivery/signup")}
            className="mt-6 bg-red-500 hover:bg-red-600 text-white font-bold text-sm md:text-base px-8 py-3.5 rounded-full transition-colors active:scale-95">
            Become a delivery partner
          </button>
        </div>
      </section>
    </div>
  );
}
