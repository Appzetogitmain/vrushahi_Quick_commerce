/**
 * A message the user can understand for a failed API request, instead of
 * "Request failed with status code 409". The server's own reason comes first.
 */
export const getApiErrorMessage = (error: any): string => {
  const serverMessage = error?.response?.data?.message;
  if (typeof serverMessage === "string" && serverMessage.trim()) return serverMessage;

  const status: number | undefined = error?.response?.status;
  if (!status) {
    if (error?.code === "ECONNABORTED" || error?.code === "ETIMEDOUT") {
      return "This is taking too long. Please check your internet and try again.";
    }
    return "Could not connect. Please check your internet and try again.";
  }
  if (status === 401) return "Please log in and try again.";
  if (status === 403) return "You don't have permission to do this.";
  if (status === 404) return "We couldn't find what you were looking for.";
  if (status === 409) return "These details are already in use.";
  if (status === 413) return "This file is too large. Please choose a smaller one.";
  if (status === 429) return "Too many attempts. Please wait a few minutes and try again.";
  if (status >= 500) return "Something went wrong on our side. Please try again in a few minutes.";
  return "Something went wrong. Please check your details and try again.";
};
