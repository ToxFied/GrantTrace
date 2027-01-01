export class RecorderPersistenceError extends Error {
  public constructor() {
    super("GrantTrace could not persist a safe observation.");
    this.name = "RecorderPersistenceError";
  }
}
