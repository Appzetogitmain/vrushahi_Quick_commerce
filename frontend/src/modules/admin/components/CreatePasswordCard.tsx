import { useState } from "react";
import { Check, Circle, Eye, EyeOff } from "lucide-react";
import { updateProfile } from "../../../services/api/admin/adminProfileService";
import { PASSWORD_RULES, isStrongPassword } from "../../../utils/passwordRules";

const EMPTY = { current: "", next: "", confirm: "" };

const FIELDS = [
  { key: "current", label: "Current Password", autoComplete: "current-password" },
  { key: "next", label: "New Password", autoComplete: "new-password" },
  { key: "confirm", label: "Confirm New Password", autoComplete: "new-password" },
] as const;

export default function CreatePasswordCard() {
  const [values, setValues] = useState(EMPTY);
  const [showPasswords, setShowPasswords] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSuccess("");

    if (!values.current) return setError("Please enter your current password.");
    if (!isStrongPassword(values.next))
      return setError("The new password does not meet all the rules below.");
    if (values.next !== values.confirm)
      return setError("New password and confirm password do not match.");
    if (values.next === values.current)
      return setError("The new password must be different from the current one.");

    setError("");
    setSaving(true);
    try {
      await updateProfile({
        currentPassword: values.current,
        newPassword: values.next,
      });
      setValues(EMPTY);
      setShowPasswords(false);
      setSuccess("New password saved. Use it the next time you log in.");
    } catch (err: any) {
      setError(
        err?.response?.data?.message ||
          "Could not save the new password. Please try again."
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="mt-6 bg-white rounded-lg shadow-sm border border-neutral-200 overflow-hidden">
      <div className="px-6 py-4 border-b border-neutral-200 bg-neutral-50 flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-neutral-900">
          Create New Password
        </h2>
        <button
          type="button"
          onClick={() => setShowPasswords(!showPasswords)}
          className="flex items-center gap-2 text-sm font-medium text-neutral-600 hover:text-neutral-900">
          {showPasswords ? <EyeOff size={18} /> : <Eye size={18} />}
          {showPasswords ? "Hide" : "Show"}
        </button>
      </div>

      <div className="p-6 space-y-5">
        {success && (
          <div role="status" className="p-3 bg-green-100 border border-green-400 text-green-700 rounded text-sm">
            {success}
          </div>
        )}
        {error && (
          <div role="alert" className="p-3 bg-red-100 border border-red-400 text-red-700 rounded text-sm">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {FIELDS.map(({ key, label, autoComplete }) => (
            <div key={key}>
              <label
                htmlFor={`password-${key}`}
                className="block text-sm font-medium text-neutral-700 mb-2">
                {label}
              </label>
              <input
                id={`password-${key}`}
                type={showPasswords ? "text" : "password"}
                autoComplete={autoComplete}
                value={values[key]}
                onChange={(e) => setValues({ ...values, [key]: e.target.value })}
                disabled={saving}
                className="w-full px-3 py-2 border border-neutral-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
              />
            </div>
          ))}
        </div>

        <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 text-sm">
          {PASSWORD_RULES.map(({ label, test }) => {
            const met = test(values.next);
            return (
              <li
                key={label}
                className={`flex items-center gap-2 ${met ? "text-green-700" : "text-neutral-500"}`}>
                {met ? <Check size={16} /> : <Circle size={16} />}
                {label}
              </li>
            );
          })}
        </ul>

        <button
          type="submit"
          disabled={saving}
          className="px-6 py-2 bg-green-600 hover:bg-green-700 text-white font-medium rounded transition-colors disabled:opacity-50 disabled:cursor-not-allowed">
          {saving ? "Saving..." : "Save New Password"}
        </button>
      </div>
    </form>
  );
}
