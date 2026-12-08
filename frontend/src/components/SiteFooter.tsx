import { Link } from 'react-router-dom';
import logoImg from '@assets/vrumarket-logo/vrumarket-user-logo.png';

interface FooterLink {
  label: string;
  to: string;
}

const SHOP_LINKS: FooterLink[] = [
  { label: 'Home', to: '/' },
  { label: 'All Categories', to: '/categories' },
  { label: 'Stores Near You', to: '/stores' },
  { label: 'Search Products', to: '/search' },
  { label: 'Order Again', to: '/order-again' },
];

const ACCOUNT_LINKS: FooterLink[] = [
  { label: 'My Account', to: '/account' },
  { label: 'My Orders', to: '/orders' },
  { label: 'Wishlist', to: '/wishlist' },
  { label: 'Saved Addresses', to: '/address-book' },
  { label: 'Cart', to: '/cart' },
];

const HELP_LINKS: FooterLink[] = [
  { label: 'Customer Support', to: '/support' },
  { label: 'FAQs', to: '/faq' },
  { label: 'About Us', to: '/about-us' },
  { label: 'Privacy Policy', to: '/privacy-policy' },
  { label: 'Terms & Policies', to: '/policy' },
];

const PARTNER_LINKS: FooterLink[] = [
  { label: 'Sell on VruMarket', to: '/sell-on-vrumarket' },
  { label: 'Seller Login', to: '/seller/login' },
  { label: 'Deliver with Us', to: '/deliver-with-us' },
  { label: 'Delivery Partner Login', to: '/delivery/login' },
];

const PLAY_STORE_URL =
  'https://play.google.com/store/apps/details?id=com.vrumarket.user&pcampaignid=web_share';
const APP_STORE_URL = 'https://apps.apple.com/in/app/vrumarket/id6780794803';

function PlayStoreIcon() {
  return (
    <svg width="20" height="22" viewBox="0 0 512 512" aria-hidden="true" className="flex-shrink-0">
      <path fill="#00D7FE" d="M47.1 9.4C37.4 14.6 31 25.3 31 38.8v434.4c0 13.5 6.4 24.2 16.1 29.4l2.5 1.3L293 261.8v-11.6L49.6 8.1l-2.5 1.3z" />
      <path fill="#FFBC00" d="m374.3 343-81.3-81.2v-11.6L374.4 169l1.8 1.1 96.3 54.7c27.5 15.6 27.5 41.2 0 56.9L376.2 342l-1.9 1z" />
      <path fill="#FF3A44" d="M376.2 342 293 256 47.1 502.6c9.1 9.6 24 10.8 40.9 1.2L376.2 342z" />
      <path fill="#00F076" d="M376.2 170 88 6.2C71.1-3.4 56.2-2.2 47.1 7.4L293 256l83.2-86z" />
    </svg>
  );
}

function AppleIcon() {
  return (
    <svg width="20" height="22" viewBox="0 0 24 24" fill="#000000" aria-hidden="true" className="flex-shrink-0">
      <path d="M17.05 12.77c-.03-2.73 2.23-4.04 2.33-4.1-1.27-1.86-3.25-2.11-3.95-2.14-1.68-.17-3.28 1-4.13 1-.85 0-2.16-.98-3.56-.95-1.83.03-3.52 1.06-4.46 2.7-1.9 3.3-.49 8.19 1.37 10.87.91 1.31 1.99 2.78 3.41 2.73 1.37-.06 1.89-.88 3.54-.88 1.65 0 2.12.88 3.56.85 1.47-.02 2.4-1.33 3.3-2.65 1.04-1.52 1.47-2.99 1.49-3.07-.03-.01-2.86-1.1-2.9-4.36zM14.38 4.6c.75-.91 1.26-2.17 1.12-3.43-1.08.04-2.39.72-3.17 1.63-.7.8-1.31 2.09-1.15 3.32 1.21.09 2.44-.61 3.2-1.52z" />
    </svg>
  );
}

function LinkColumn({ title, links }: { title: string; links: FooterLink[] }) {
  return (
    <div className="min-w-0">
      <h3 className="text-[11px] font-black uppercase tracking-widest text-neutral-400 mb-3">
        {title}
      </h3>
      <ul className="space-y-2">
        {links.map((link) => (
          <li key={link.to + link.label}>
            <Link
              to={link.to}
              className="text-sm text-neutral-600 hover:text-[#ff4d6d] transition-colors"
            >
              {link.label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function SiteFooter() {
  const year = new Date().getFullYear();

  return (
    <footer className="hidden md:block w-full border-t border-neutral-200 bg-neutral-50 mt-10">
      <div className="max-w-7xl mx-auto px-6 lg:px-8 py-10">
        <div className="grid grid-cols-2 lg:grid-cols-6 gap-8">
          {/* Brand */}
          <div className="col-span-2 lg:col-span-1">
            <img
              src={logoImg}
              alt="VruMarket"
              className="h-12 w-auto object-contain mb-3"
              draggable={false}
            />
            <p className="text-sm text-neutral-500 leading-relaxed max-w-xs">
              Groceries and daily essentials from stores near you, delivered in
              minutes.
            </p>
          </div>

          <LinkColumn title="Shop" links={SHOP_LINKS} />
          <LinkColumn title="Your Account" links={ACCOUNT_LINKS} />
          <LinkColumn title="Help" links={HELP_LINKS} />
          <LinkColumn title="Partner With Us" links={PARTNER_LINKS} />

          {/* Download App */}
          <div className="col-span-2 lg:col-span-1 min-w-0">
            <h3 className="text-[11px] font-black uppercase tracking-widest text-neutral-400 mb-3">
              Download App
            </h3>
            <div className="flex flex-col gap-3 max-w-[260px]">
              <a
                href={PLAY_STORE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-2.5 rounded-lg border border-neutral-300 bg-white px-4 py-3 hover:border-neutral-400 hover:shadow-sm transition-all"
              >
                <PlayStoreIcon />
                <span className="text-sm font-bold text-neutral-900 whitespace-nowrap">
                  Get it on play store
                </span>
              </a>
              <a
                href={APP_STORE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-2.5 rounded-lg border border-neutral-300 bg-white px-4 py-3 hover:border-neutral-400 hover:shadow-sm transition-all"
              >
                <AppleIcon />
                <span className="text-sm font-bold text-neutral-900 whitespace-nowrap">
                  Get it on app store
                </span>
              </a>
            </div>
          </div>
        </div>

        <div className="mt-10 pt-6 border-t border-neutral-200 flex flex-col lg:flex-row items-center justify-between gap-3">
          <p className="text-xs text-neutral-500">
            © {year} VruMarket. All rights reserved.
          </p>
          <div className="flex items-center gap-5">
            <Link to="/privacy-policy" className="text-xs text-neutral-500 hover:text-[#ff4d6d] transition-colors">
              Privacy
            </Link>
            <Link to="/policy" className="text-xs text-neutral-500 hover:text-[#ff4d6d] transition-colors">
              Terms
            </Link>
            <Link to="/support" className="text-xs text-neutral-500 hover:text-[#ff4d6d] transition-colors">
              Contact
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
