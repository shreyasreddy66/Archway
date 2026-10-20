import { randomBytes } from "node:crypto";

export const sessionCookieName = "aws_diagrammer_session";

type TokenFactory = () => string;

const randomToken: TokenFactory = () => randomBytes(32).toString("base64url");

export type SessionManager = Readonly<{
  createBootstrapToken: () => string;
  exchangeBootstrapToken: (bootstrapToken: string) => string | undefined;
  isValidSession: (sessionToken: string | undefined) => boolean;
}>;

export const createSessionManager = (
  createToken: TokenFactory = randomToken,
): SessionManager => {
  const bootstrapTokens = new Set<string>();
  const sessionTokens = new Set<string>();

  return {
    createBootstrapToken: () => {
      const token = createToken();
      bootstrapTokens.add(token);
      return token;
    },
    exchangeBootstrapToken: (bootstrapToken) => {
      if (!bootstrapTokens.delete(bootstrapToken)) {
        return undefined;
      }
      const sessionToken = createToken();
      sessionTokens.add(sessionToken);
      return sessionToken;
    },
    isValidSession: (sessionToken) =>
      sessionToken !== undefined && sessionTokens.has(sessionToken),
  };
};
