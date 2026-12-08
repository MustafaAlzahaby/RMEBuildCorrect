import { createContext, useContext } from "react";

export const SubmissionActivityContext = createContext({
  count: 0,
  revision: 0,
  latest: undefined as string | undefined,
  acknowledge: async () => {},
});

export function useSubmissionActivity() {
  return useContext(SubmissionActivityContext);
}
