const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * Validate full name input.
 */
export function validateFullName(fullName) {
  const value = String(fullName ?? "").trim();
  if (!value) return "Full name is required.";
  if (value.length < 2) return "Full name must be at least 2 characters.";
  if (value.length > 80) return "Full name must be 80 characters or fewer.";
  return null;
}

/**
 * Validate email address input.
 */
export function validateEmail(email) {
  const value = String(email ?? "").trim();
  if (!value) return "Email address is required.";
  if (value.length > 254 || !EMAIL_REGEX.test(value)) {
    return "Please enter a valid email address.";
  }
  return null;
}

/**
 * Validate password complexity for registration, password reset, and password change.
 */
export function validatePassword(password) {
  const value = String(password ?? "");
  if (!value) return "Password is required.";
  if (value.length < 8) return "Password must be at least 8 characters long.";
  if (value.length > 128) return "Password must be 128 characters or fewer.";
  if (!/[A-Z]/.test(value) || !/[a-z]/.test(value) || !/\d/.test(value)) {
    return "Password must include uppercase, lowercase, and at least one number.";
  }
  return null;
}

/**
 * Validate registration payload and return field-level errors if invalid.
 */
export function validateRegistrationPayload(body) {
  const fieldErrors = {};
  const fullNameErr = validateFullName(body?.fullName);
  if (fullNameErr) fieldErrors.fullName = fullNameErr;

  const emailErr = validateEmail(body?.email);
  if (emailErr) fieldErrors.email = emailErr;

  const passwordErr = validatePassword(body?.password);
  if (passwordErr) fieldErrors.password = passwordErr;

  const confirmPassword = String(body?.confirmPassword ?? "");
  if (!confirmPassword) {
    fieldErrors.confirmPassword = "Please confirm your password.";
  } else if (confirmPassword !== String(body?.password ?? "")) {
    fieldErrors.confirmPassword = "Passwords do not match.";
  }

  return {
    valid: Object.keys(fieldErrors).length === 0,
    fieldErrors,
  };
}

/**
 * Validate login payload.
 */
export function validateLoginPayload(body) {
  const fieldErrors = {};
  const emailErr = validateEmail(body?.email);
  if (emailErr) fieldErrors.email = emailErr;

  if (!String(body?.password ?? "")) {
    fieldErrors.password = "Password is required.";
  }

  return {
    valid: Object.keys(fieldErrors).length === 0,
    fieldErrors,
  };
}

/**
 * Validate password reset payload.
 */
export function validateResetPayload(body) {
  const fieldErrors = {};
  if (!String(body?.token ?? "").trim()) {
    fieldErrors.token = "Reset token is missing or invalid.";
  }

  const passwordErr = validatePassword(body?.password);
  if (passwordErr) fieldErrors.password = passwordErr;

  const confirmPassword = String(body?.confirmPassword ?? "");
  if (!confirmPassword) {
    fieldErrors.confirmPassword = "Please confirm your new password.";
  } else if (confirmPassword !== String(body?.password ?? "")) {
    fieldErrors.confirmPassword = "Passwords do not match.";
  }

  return {
    valid: Object.keys(fieldErrors).length === 0,
    fieldErrors,
  };
}

/**
 * Validate profile update payload.
 */
export function validateProfileUpdatePayload(body) {
  const fieldErrors = {};
  const fullNameErr = validateFullName(body?.fullName);
  if (fullNameErr) fieldErrors.fullName = fullNameErr;

  const role = String(body?.role ?? "").trim();
  if (role.length > 80) {
    fieldErrors.role = "Role must be 80 characters or fewer.";
  }

  const station = String(body?.station ?? "").trim();
  if (station.length > 60) {
    fieldErrors.station = "Station identifier must be 60 characters or fewer.";
  }

  return {
    valid: Object.keys(fieldErrors).length === 0,
    fieldErrors,
  };
}

/**
 * Validate password change payload.
 */
export function validatePasswordChangePayload(body) {
  const fieldErrors = {};
  if (!String(body?.currentPassword ?? "")) {
    fieldErrors.currentPassword = "Current password is required.";
  }

  const newPasswordErr = validatePassword(body?.newPassword);
  if (newPasswordErr) fieldErrors.newPassword = newPasswordErr;

  const confirmNewPassword = String(body?.confirmNewPassword ?? "");
  if (!confirmNewPassword) {
    fieldErrors.confirmNewPassword = "Please confirm your new password.";
  } else if (confirmNewPassword !== String(body?.newPassword ?? "")) {
    fieldErrors.confirmNewPassword = "New passwords do not match.";
  }

  return {
    valid: Object.keys(fieldErrors).length === 0,
    fieldErrors,
  };
}

/**
 * Validate manual or AI-assisted observation annotation payload (with optional bounding box).
 */
export function validateAnnotationPayload(body, options = {}) {
  const { partial = false } = options;
  const fieldErrors = {};

  if (!partial || body?.label !== undefined) {
    const label = String(body?.label ?? "").trim();
    if (!label || label.length < 2) {
      fieldErrors.label = "Observation label must be at least 2 characters.";
    } else if (label.length > 80) {
      fieldErrors.label = "Observation label must be 80 characters or fewer.";
    }
  }

  const allowedCategories = ["Marine debris", "Infrastructure", "Marine life", "Water clarity", "Other"];
  if (!partial || body?.category !== undefined) {
    const category = String(body?.category ?? "").trim();
    if (!allowedCategories.includes(category)) {
      fieldErrors.category = "Select a valid observation category.";
    }
  }

  if (body?.notes !== undefined) {
    const notes = String(body.notes ?? "").trim();
    if (notes.length > 400) {
      fieldErrors.notes = "Notes must be 400 characters or fewer.";
    }
  }

  const bboxFields = [body?.bboxX, body?.bboxY, body?.bboxW, body?.bboxH];
  const anyBboxProvided = bboxFields.some((v) => v !== undefined && v !== null && v !== "");
  if (anyBboxProvided) {
    const nums = bboxFields.map(Number);
    if (nums.some((n) => !Number.isFinite(n))) {
      fieldErrors.bbox = "Bounding box coordinates must be valid numbers.";
    } else {
      const [x, y, w, h] = nums;
      if (x < 0 || x > 100 || y < 0 || y > 100 || w < 0.5 || w > 100 || h < 0.5 || h > 100) {
        fieldErrors.bbox = "Bounding box coordinates must be percentages within 0–100 (width/height >= 0.5%).";
      }
    }
  }

  if (body?.confidence !== undefined && body?.confidence !== null && body?.confidence !== "") {
    const conf = Number(body.confidence);
    if (!Number.isFinite(conf) || conf < 0 || conf > 100) {
      fieldErrors.confidence = "Confidence must be a percentage between 0 and 100.";
    }
  }

  return {
    valid: Object.keys(fieldErrors).length === 0,
    fieldErrors,
  };
}
