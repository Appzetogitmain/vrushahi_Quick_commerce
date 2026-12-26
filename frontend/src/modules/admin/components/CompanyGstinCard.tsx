import { useEffect, useState } from "react";
import {
  getAppSettings,
  updateAppSettings,
} from "../../../services/api/admin/adminSettingsService";

/** Edits the same GST number as the Billing & Charges page */
export default function CompanyGstinCard() {
  const [gstin, setGstin] = useState("");
  const [savedGstin, setSavedGstin] = useState("");
  // Editing starts only once the saved number is known, so it can't be overwritten blindly
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(null);

  useEffect(() => {
    getAppSettings()
      .then((response) => {
        if (!response.success) throw new Error();
        const saved = response.data?.companyGstin || "";
        setGstin(saved);
        setSavedGstin(saved);
        setLoaded(true);
      })
      .catch(() =>
        setMessage({
          text: "Failed to load your GST number. Please refresh the page.",
          isError: true,
        })
      );
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSaving(true);
      setMessage(null);
      const response = await updateAppSettings({ companyGstin: gstin });
      if (!response.success) throw new Error(response.message);
      const saved = response.data?.companyGstin || "";
      setGstin(saved);
      setSavedGstin(saved);
      setMessage({
        text: saved ? "GST number saved" : "GST number removed",
        isError: false,
      });
    } catch (err: any) {
      setMessage({
        text:
          err.response?.data?.message ||
          "Failed to save the GST number. Please try again.",
        isError: true,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-white rounded-lg shadow-sm border border-neutral-200 mb-6">
      <div className="bg-teal-600 text-white px-6 py-4 rounded-t-lg">
        <h2 className="text-lg font-semibold">GST Number</h2>
      </div>
      <form onSubmit={handleSave} className="p-6">
        <label
          htmlFor="taxes-company-gstin"
          className="block text-sm font-medium text-neutral-700 mb-2">
          Your GST Number (GSTIN)
        </label>
        <div className="flex flex-col sm:flex-row gap-3">
          <input
            id="taxes-company-gstin"
            type="text"
            maxLength={15}
            value={gstin}
            onChange={(e) => {
              setGstin(e.target.value.toUpperCase().replace(/[^0-9A-Z]/g, ""));
              setMessage(null);
            }}
            disabled={!loaded || saving}
            placeholder="15-character GSTIN"
            className="w-full sm:max-w-sm px-3 py-2 border border-neutral-300 rounded focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none disabled:bg-neutral-50"
          />
          <button
            type="submit"
            disabled={!loaded || saving || gstin === savedGstin}
            className="bg-teal-600 hover:bg-teal-700 disabled:bg-neutral-400 disabled:cursor-not-allowed text-white px-6 py-2 rounded font-medium transition-colors">
            {saving ? "Saving..." : "Save"}
          </button>
        </div>
        {message && (
          <p
            role={message.isError ? "alert" : "status"}
            className={`mt-2 text-sm ${
              message.isError ? "text-red-600" : "text-green-700"
            }`}>
            {message.text}
          </p>
        )}
        <p className="mt-2 text-xs text-neutral-500">
          Shown on invoices for items from sellers who sell under your GST. This
          is the same number as on the Billing &amp; Charges page.
        </p>
      </form>
    </div>
  );
}
