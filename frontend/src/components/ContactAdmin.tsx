import { useEffect, useState } from 'react';
import api from '../services/api/config';

interface ContactAdminProps {
  text: string;
  /** Put in the email subject, so the admin knows which order it is */
  orderNumber?: string;
  className?: string;
}

/** Call or email the admin, with the support contacts set in Billing Settings */
export default function ContactAdmin({ text, orderNumber, className = '' }: ContactAdminProps) {
  const [contact, setContact] = useState<{ supportPhone?: string; supportEmail?: string } | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    api
      .get('/customer/home/settings')
      .then((response) => active && setContact(response.data?.data || null))
      .catch((error) => console.error('Failed to load admin contact:', error))
      .finally(() => active && setLoaded(true));
    return () => {
      active = false;
    };
  }, []);

  const phone = contact?.supportPhone;
  const email = contact?.supportEmail;
  const subject = encodeURIComponent(orderNumber ? `Help with order #${orderNumber}` : 'Help with an order');

  return (
    <div className={`bg-white border border-neutral-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center gap-3 ${className}`}>
      <p className="flex-1 text-sm text-neutral-700">{text}</p>
      <div className="flex flex-wrap gap-2">
        {phone && (
          <a href={`tel:${phone}`} className="px-4 py-2 text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 rounded-lg">
            Call Vrumarket
          </a>
        )}
        {email && (
          <a
            href={`mailto:${email}?subject=${subject}`}
            className="px-4 py-2 text-sm font-medium text-teal-700 border border-teal-300 hover:bg-teal-50 rounded-lg"
          >
            Email Vrumarket
          </a>
        )}
        {loaded && !phone && !email && <span className="text-sm text-neutral-500">Vrumarket contact is not available right now</span>}
      </div>
    </div>
  );
}
