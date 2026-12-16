import re
from app.extensions import db
from app.models.user import User
from app.services.exceptions import ServiceError

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def validate_email(email: str) -> str:
    cleaned = (email or "").strip().lower()
    if not cleaned or not EMAIL_RE.match(cleaned) or len(cleaned) > 180:
        raise ServiceError("Please provide a valid email address.", 400, "invalid_email")
    return cleaned


def validate_password(password: str) -> str:
    if not password or len(password) < 8:
        raise ServiceError("Password must be at least 8 characters long.", 400, "weak_password")
    if len(password) > 128:
        raise ServiceError("Password must be 128 characters or fewer.", 400, "invalid_password")
    return password


def validate_full_name(full_name: str) -> str:
    cleaned = (full_name or "").strip()
    if len(cleaned) < 2 or len(cleaned) > 120:
        raise ServiceError("Full name must be between 2 and 120 characters.", 400, "invalid_name")
    return cleaned


def bootstrap_admin(name: str, email: str, password: str) -> User | None:
    """Create the initial admin account from environment variables if not already present."""
    if not email or not password:
        return None
    normalized_email = email.strip().lower()
    existing = User.query.filter_by(email=normalized_email).first()
    if existing:
        return existing
    admin = User(
        full_name=(name or "System Administrator").strip(),
        email=normalized_email,
        role="admin",
        is_active=True,
    )
    admin.set_password(password)
    db.session.add(admin)
    db.session.commit()
    return admin


def register_user(full_name: str, email: str, password: str) -> User:
    """Public registration always assigns the 'staff' role."""
    cleaned_name = validate_full_name(full_name)
    cleaned_email = validate_email(email)
    valid_password = validate_password(password)

    if User.query.filter_by(email=cleaned_email).first():
        raise ServiceError("An account with this email already exists.", 409, "email_exists")

    user = User(
        full_name=cleaned_name,
        email=cleaned_email,
        role="staff",
        is_active=True,
    )
    user.set_password(valid_password)
    db.session.add(user)
    db.session.commit()
    return user


def authenticate_user(email: str, password: str) -> User:
    cleaned_email = (email or "").strip().lower()
    if not cleaned_email or not password:
        raise ServiceError("Email and password are required.", 400, "missing_credentials")

    user = User.query.filter_by(email=cleaned_email).first()
    if not user or not user.check_password(password):
        raise ServiceError("Invalid email or password.", 401, "invalid_credentials")
    if not user.is_active:
        raise ServiceError("This account has been deactivated. Contact an administrator.", 403, "account_inactive")
    return user


def update_profile(user: User, full_name: str, email: str) -> User:
    cleaned_name = validate_full_name(full_name)
    cleaned_email = validate_email(email)

    duplicate = User.query.filter(User.email == cleaned_email, User.id != user.id).first()
    if duplicate:
        raise ServiceError("Another user is already using that email address.", 409, "email_exists")

    user.full_name = cleaned_name
    user.email = cleaned_email
    db.session.commit()
    return user


def change_password(user: User, current_password: str, new_password: str) -> None:
    if not current_password or not user.check_password(current_password):
        raise ServiceError("Current password is incorrect.", 400, "incorrect_password")
    valid_new = validate_password(new_password)
    if current_password == valid_new:
        raise ServiceError("New password must be different from your current password.", 400, "same_password")
    user.set_password(valid_new)
    db.session.commit()


def list_users() -> list[User]:
    return User.query.order_by(User.created_at.desc()).all()


def admin_create_user(full_name: str, email: str, password: str, role: str = "staff") -> User:
    cleaned_name = validate_full_name(full_name)
    cleaned_email = validate_email(email)
    valid_password = validate_password(password)
    if role not in ("admin", "staff"):
        raise ServiceError("Role must be either 'admin' or 'staff'.", 400, "invalid_role")

    if User.query.filter_by(email=cleaned_email).first():
        raise ServiceError("An account with this email already exists.", 409, "email_exists")

    user = User(
        full_name=cleaned_name,
        email=cleaned_email,
        role=role,
        is_active=True,
    )
    user.set_password(valid_password)
    db.session.add(user)
    db.session.commit()
    return user


def admin_update_user(target_user_id: int, acting_user_id: int, data: dict) -> User:
    user = db.session.get(User, target_user_id)
    if not user:
        raise ServiceError("User not found.", 404, "not_found")

    if "full_name" in data and data["full_name"] is not None:
        user.full_name = validate_full_name(data["full_name"])

    if "email" in data and data["email"] is not None:
        cleaned_email = validate_email(data["email"])
        dup = User.query.filter(User.email == cleaned_email, User.id != user.id).first()
        if dup:
            raise ServiceError("Another user already uses this email.", 409, "email_exists")
        user.email = cleaned_email

    if "role" in data and data["role"] is not None:
        new_role = data["role"]
        if new_role not in ("admin", "staff"):
            raise ServiceError("Role must be 'admin' or 'staff'.", 400, "invalid_role")
        if user.role == "admin" and new_role != "admin":
            active_admins = User.query.filter_by(role="admin", is_active=True).count()
            if active_admins <= 1:
                raise ServiceError("Cannot demote the last active administrator.", 409, "last_admin")
            if user.id == acting_user_id:
                raise ServiceError("You cannot remove your own admin privileges.", 409, "self_demotion")
        user.role = new_role

    if "is_active" in data and data["is_active"] is not None:
        desired_active = bool(data["is_active"])
        if not desired_active and user.id == acting_user_id:
            raise ServiceError("You cannot deactivate your own account.", 409, "self_deactivation")
        if not desired_active and user.role == "admin":
            active_admins = User.query.filter_by(role="admin", is_active=True).count()
            if active_admins <= 1:
                raise ServiceError("Cannot deactivate the last active administrator.", 409, "last_admin")
        user.is_active = desired_active

    if data.get("password"):
        user.set_password(validate_password(data["password"]))

    db.session.commit()
    return user


def admin_delete_user(target_user_id: int, acting_user_id: int) -> None:
    user = db.session.get(User, target_user_id)
    if not user:
        raise ServiceError("User not found.", 404, "not_found")
    if user.id == acting_user_id:
        raise ServiceError("You cannot delete your own account while signed in.", 409, "self_delete")
    if user.role == "admin":
        admin_count = User.query.filter_by(role="admin", is_active=True).count()
        if admin_count <= 1:
            raise ServiceError("Cannot delete the last active administrator.", 409, "last_admin")

    db.session.delete(user)
    db.session.commit()
