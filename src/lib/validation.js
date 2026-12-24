const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function validateFullName(fullName) {
  const value = String(fullName ?? "").trim();
  if (!value) return "Full name is required.";
  if (value.length < 2) return "Full name must be at least 2 characters.";
  if (value.length > 80) return "Full name must be 80 characters or fewer.";
  return "";
}

export function validateEmail(email) {
  const value = String(email ?? "").trim();
  if (!value) return "Email address is required.";
  if (value.length > 254 || !EMAIL_REGEX.test(value)) {
    return "Please enter a valid email address.";
  }
  return "";
}

export function validatePassword(password) {
  const value = String(password ?? "");
  if (!value) return "Password is required.";
  if (value.length < 8) return "Password must be at least 8 characters long.";
  if (value.length > 128) return "Password must be 128 characters or fewer.";
  if (!/[A-Z]/.test(value) || !/[a-z]/.test(value) || !/\d/.test(value)) {
    return "Include uppercase, lowercase, and at least one number.";
  }
  return "";
}

export function validateConfirmPassword(password, confirmPassword) {
  if (!String(confirmPassword ?? "")) return "Please confirm your password.";
  if (String(confirmPassword) !== String(password)) {
    return "Passwords do not match.";
  }
  return "";
}

export function getPasswordChecks(password) {
  const value = String(password ?? "");
  return [
    { id: "length", label: "At least 8 characters", met: value.length >= 8 },
    { id: "upper", label: "One uppercase letter", met: /[A-Z]/.test(value) },
    { id: "lower", label: "One lowercase letter", met: /[a-z]/.test(value) },
    { id: "number", label: "One number", met: /\d/.test(value) },
  ];
}
