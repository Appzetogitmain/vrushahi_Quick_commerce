import { useNavigate } from "react-router-dom";

// Play Store listing for the VruMarket seller app.
const SELLER_APP_PLAY_STORE_URL =
  "https://play.google.com/store/apps/details?id=com.vrumarket.seller&pcampaignid=web_share";

const HIGHLIGHTS = [
  {
    title: "Reach customers nearby",
    body: "Your store appears to shoppers in your delivery area the moment you go live, so you start showing up in searches without spending on ads.",
  },
  {
    title: "We handle the delivery",
    body: "Our delivery partners pick up from your store and take it to the customer. No fleet to run, no riders to manage.",
  },
  {
    title: "Your catalogue, your prices",
    body: "Add products, set prices and stock, run offers, and pause anything that runs out — all from the seller app or dashboard.",
  },
  {
    title: "Orders and payouts in one place",
    body: "Track live orders, past orders and settlements as they happen, with every payout recorded against the orders it covers.",
  },
];

const STEPS = [
  {
    title: "Register your store",
    body: "Sign up with your phone number and tell us about your business.",
  },
  {
    title: "Submit documents",
    body: "Add your GST details, ID and bank account so we can verify and pay you.",
  },
  {
    title: "List your products",
    body: "Upload your catalogue with prices, stock and images — in bulk or one by one.",
  },
  {
    title: "Start selling",
    body: "Once approved, your store goes live and orders start coming in.",
  },
];

const REQUIREMENTS = [
  "A registered business or shop",
  "GSTIN, where your category requires it",
  "Government ID of the business owner",
  "A bank account in the business name",
  "Product images and pricing for your catalogue",
];

function StorefrontIllustration() {
  return (
    <svg
      viewBox="0 0 420 300"
      className="w-full h-auto"
      role="img"
      aria-label="Shop owner at a storefront with an order on a phone">
      {/* Ground */}
      <ellipse cx="210" cy="262" rx="180" ry="16" fill="#00000010" />

      {/* Shop building */}
      <rect x="38" y="96" width="196" height="150" rx="10" fill="#f3f4f6" />
      <rect x="38" y="96" width="196" height="26" rx="8" fill="#6d28d9" />

      {/* Awning */}
      <path d="M30 122h212l-14 34H44z" fill="#8b5cf6" />
      <path d="M58 122l-9 34M86 122l-7 34M114 122l-4 34M142 122l-1 34M170 122l2 34M198 122l5 34" stroke="#ffffff" strokeWidth="3" opacity="0.5" />

      {/* Window and door */}
      <rect x="60" y="172" width="70" height="56" rx="6" fill="#ffffff" />
      <rect x="60" y="172" width="70" height="56" rx="6" fill="#a78bfa" opacity="0.25" />
      <path d="M95 172v56M60 200h70" stroke="#ffffff" strokeWidth="3" />
      <rect x="152" y="172" width="54" height="74" rx="6" fill="#ddd6fe" />
      <circle cx="196" cy="212" r="3.5" fill="#6d28d9" />

      {/* Crates of stock */}
      <rect x="246" y="206" width="46" height="40" rx="6" fill="#f59e0b" />
      <path d="M269 206v40M246 226h46" stroke="#ffffff" strokeWidth="3" />
      <rect x="252" y="172" width="34" height="30" rx="5" fill="#fbbf24" />

      {/* Phone with incoming order */}
      <rect x="300" y="60" width="92" height="170" rx="16" fill="#1f2937" />
      <rect x="307" y="70" width="78" height="150" rx="10" fill="#ffffff" />
      <rect x="317" y="84" width="58" height="10" rx="5" fill="#ede9fe" />
      <rect x="317" y="104" width="58" height="30" rx="6" fill="#f5f3ff" />
      <rect x="324" y="112" width="30" height="6" rx="3" fill="#c4b5fd" />
      <rect x="324" y="122" width="42" height="6" rx="3" fill="#ddd6fe" />
      <rect x="317" y="142" width="58" height="30" rx="6" fill="#f5f3ff" />
      <rect x="324" y="150" width="34" height="6" rx="3" fill="#c4b5fd" />
      <rect x="324" y="160" width="40" height="6" rx="3" fill="#ddd6fe" />
      <rect x="317" y="182" width="58" height="22" rx="8" fill="#6d28d9" />
      <rect x="332" y="190" width="28" height="6" rx="3" fill="#ffffff" />

      {/* Shopkeeper */}
      <circle cx="210" cy="150" r="19" fill="#f8b48a" />
      <path d="M191 147a19 19 0 0138 0z" fill="#1f2937" />
      <path
        d="M195 172h30c11 0 18 9 18 20v54h-66v-54c0-11 7-20 18-20z"
        fill="#6d28d9"
      />
      <path d="M210 172l8 16-8 10-8-10z" fill="#ffffff" opacity="0.9" />
    </svg>
  );
}

export default function SellOnVruMarket() {
  const navigate = useNavigate();

  return (
    <div className="bg-white min-h-screen pt-[var(--status-bar-inset)] pb-24 md:pb-0">
      {/* Hero */}
      <section className="bg-gradient-to-b from-violet-50 to-white border-b border-neutral-100">
        <div className="max-w-6xl mx-auto px-4 md:px-8 py-10 md:py-16 grid md:grid-cols-2 gap-8 md:gap-12 items-center">
          <div>
            <span className="inline-block text-[11px] font-black uppercase tracking-widest text-violet-600 bg-violet-100 px-3 py-1.5 rounded-full mb-4">
              VruMarket Seller
            </span>
            <h1 className="text-4xl md:text-6xl font-black text-neutral-800 leading-[1.05] tracking-tight">
              Sell on
              <span className="block text-neutral-400">VruMarket</span>
            </h1>
            <p className="mt-4 text-sm md:text-base text-neutral-600 leading-relaxed max-w-md">
              Put your shop in front of customers nearby and let us handle the
              delivery. List your products, manage orders from your phone, and
              get paid for everything you sell.
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => navigate("/seller/signup")}
                className="bg-violet-600 hover:bg-violet-700 text-white font-bold text-sm md:text-base px-7 py-3 rounded-full transition-colors active:scale-95">
                Start selling
              </button>
              <button
                type="button"
                onClick={() => navigate("/seller/login")}
                className="border border-neutral-300 hover:border-neutral-400 text-neutral-800 font-bold text-sm md:text-base px-7 py-3 rounded-full transition-colors active:scale-95">
                Seller login
              </button>
            </div>
          </div>

          <div className="order-first md:order-last">
            <StorefrontIllustration />
          </div>
        </div>
      </section>

      {/* Why sell with us */}
      <section className="max-w-6xl mx-auto px-4 md:px-8 py-10 md:py-16">
        <h2 className="text-2xl md:text-3xl font-black text-neutral-800 tracking-tight">
          Why sell on VruMarket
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
                <span className="w-9 h-9 rounded-full bg-violet-600 text-white font-black text-sm flex items-center justify-center">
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
            Get the seller app
          </h2>
          <p className="mt-2 text-sm text-neutral-300 leading-relaxed">
            Accept orders, update stock and prices, and keep an eye on your
            payouts — all from the VruMarket Seller app for Android.
          </p>
          <a
            href={SELLER_APP_PLAY_STORE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-6 inline-flex items-center gap-3 bg-white text-neutral-900 rounded-2xl px-5 py-3 font-bold w-fit hover:bg-neutral-100 transition-colors active:scale-95">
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
        </div>
      </section>

      {/* Closing call to action */}
      <section className="border-t border-neutral-100">
        <div className="max-w-6xl mx-auto px-4 md:px-8 py-10 md:py-14 text-center">
          <h2 className="text-2xl md:text-3xl font-black text-neutral-800 tracking-tight">
            Ready to open your store?
          </h2>
          <p className="mt-2 text-sm md:text-base text-neutral-600">
            Register today and start selling as soon as you're approved.
          </p>
          <button
            type="button"
            onClick={() => navigate("/seller/signup")}
            className="mt-6 bg-violet-600 hover:bg-violet-700 text-white font-bold text-sm md:text-base px-8 py-3.5 rounded-full transition-colors active:scale-95">
            Become a seller
          </button>
        </div>
      </section>
    </div>
  );
}
