/** Message is safe to show to the user. */
export class UserError extends Error {}
/** The record is there but its file is lost. A phone that still has the file may send it again. */
export class LostFileError extends UserError {}
export class AuthError extends UserError {}
/** The user changed; not a permission problem of this action. */
export class SessionError extends AuthError {}
