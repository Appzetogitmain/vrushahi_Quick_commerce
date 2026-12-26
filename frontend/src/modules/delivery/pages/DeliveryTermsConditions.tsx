import { useState, useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { getPublicPolicies, Policy } from "../../../services/api/customerPolicyService";

export default function DeliveryTermsConditions() {
  const navigate = useNavigate();
  const location = useLocation();

  // When the URL is opened directly there is no previous page to go back to
  const handleBack = () => {
    if (location.key === "default") navigate("/delivery/login", { replace: true });
    else navigate(-1);
  };

  const [policy, setPolicy] = useState<Policy | null>(null);
  const [loading, setLoading] = useState(true);
  const content = (policy?.content || "")
    .replace(/\n*Last\s+Updated\s*:\s*[^\n]*/gi, "")
    .trim();
  // Admins can save a link instead of the full text
  const linkText = content.replace(/<[^>]+>/g, "").trim();
  const isLink = /^https?:\/\/\S+$/i.test(linkText);

  useEffect(() => {
    const fetchPolicy = async () => {
      try {
        setLoading(true);
        const response = await getPublicPolicies("delivery");
        if (response.success && response.data && response.data.length > 0) {
          const foundPolicy = response.data.find((p) =>
            /terms|conditions/i.test(p.title)
          ) || response.data.find((p) => !/privacy/i.test(p.title));
          setPolicy(foundPolicy || null);
        }
      } catch (err) {
        console.error("Failed to fetch delivery terms and conditions:", err);
      } finally {
        setLoading(false);
      }
    };

    fetchPolicy();
  }, []);

  return (
    <div className="app-screen overflow-y-auto bg-[radial-gradient(ellipse_at_top_left,_var(--tw-gradient-stops))] from-green-50 via-slate-50 to-teal-50 flex flex-col font-sans pb-20">
      {/* Top Header */}
      <div className="bg-white/80 backdrop-blur-md border-b border-green-100/50 pb-4 pt-6 px-6 flex items-center gap-4 shrink-0 sticky top-0 z-10 shadow-sm">
        <button
          onClick={handleBack}
          aria-label="Go back"
          className="p-2.5 rounded-full bg-neutral-100 text-neutral-600 hover:bg-green-50 hover:text-green-600 transition-all active:scale-95"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M15 18L9 12L15 6" />
          </svg>
        </button>
        <div>
          <h1 className="text-xl font-bold text-neutral-900">
            Terms & Conditions
          </h1>
        </div>
      </div>

      {/* Content Area */}
      <div className="flex-1 shrink-0 max-w-3xl w-full mx-auto px-6 py-8">
        <div className="bg-white rounded-[2rem] border border-green-100/50 shadow-[0_15px_30px_rgba(0,0,0,0.02)] p-6 sm:p-10">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-24">
              <div className="w-10 h-10 border-4 border-green-100 border-t-green-600 rounded-full animate-spin mb-4" />
              <p className="text-neutral-500 font-medium text-sm">Fetching terms & conditions...</p>
            </div>
          ) : policy ? (
            <div className="prose prose-neutral max-w-none">
              <div className="whitespace-pre-wrap text-neutral-700 leading-relaxed text-[15px] space-y-4">
                {isLink ? (
                  <a href={linkText} target="_blank" rel="noopener noreferrer" className="text-green-600 font-bold hover:underline break-all">
                    {linkText}
                  </a>
                ) : content}
              </div>
              <div className="mt-12 pt-8 border-t border-neutral-100 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 text-xs text-neutral-400 font-medium">
                <span>VRUSHAHI DELIVERY PARTNER APP</span>
                <span>
                  Last updated: {policy.updatedAt ? new Date(policy.updatedAt).toLocaleDateString('en-IN', {
                    day: 'numeric',
                    month: 'long',
                    year: 'numeric'
                  }) : 'N/A'}
                </span>
              </div>
            </div>
          ) : (
            <div className="text-center py-20">
              <div className="w-16 h-16 bg-neutral-50 rounded-full flex items-center justify-center mx-auto mb-4 text-neutral-300">
                <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                  <polyline points="14 2 14 8 20 8" />
                </svg>
              </div>
              <p className="text-neutral-500 font-medium">Terms & Conditions are currently unavailable.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
