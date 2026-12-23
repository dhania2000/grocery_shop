/** Message is safe to show to the user. */
export class UserError extends Error {}
export class AuthError extends UserError {}
/** The user changed; not a permission problem of this action. */
export class SessionError extends AuthError {}
