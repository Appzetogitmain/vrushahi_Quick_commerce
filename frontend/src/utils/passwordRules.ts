/** What an admin password must contain. Same rules as the Admin model on the server. */
export const PASSWORD_RULES: { label: string; test: (password: string) => boolean }[] = [
  { label: "At least 8 characters", test: (p) => p.length >= 8 },
  { label: "An uppercase letter", test: (p) => /[A-Z]/.test(p) },
  { label: "A lowercase letter", test: (p) => /[a-z]/.test(p) },
  { label: "A number", test: (p) => /\d/.test(p) },
  { label: "A special character", test: (p) => /[\W_]/.test(p) },
];

export const isStrongPassword = (password: string) =>
  PASSWORD_RULES.every((rule) => rule.test(password));
