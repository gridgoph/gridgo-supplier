import { create } from "zustand";
import { persist } from "zustand/middleware";

import type { VerificationDocumentType } from "@/lib/api";
import { createPersistStorage } from "@/lib/persistStorage";
import { EMPTY_ELIGIBILITY, type Eligibility } from "@/lib/guidedSignup";
import type { ShopPin } from "@/lib/shopLocation";

/**
 * A half-finished shop account survives the app closing.
 *
 * Onboarding is four screens, and a shop owner filling them in is standing in a
 * working print shop: the phone rings, a customer walks in, the app goes to the
 * background. Losing four screens of typing at that point is how a sign-up
 * never gets finished, so every step writes here as it goes and each screen
 * reads back what it left.
 *
 * The password is the one field that is **not** persisted. Everything else is
 * ordinary business detail a shop puts on its own signage; a password on disk
 * is a liability the moment a phone is shared, and it costs one field to retype
 * in the rare case a draft is resumed after a relaunch.
 */

/** A document the shop has picked but GRIDGO has not stored yet. */
export type PickedDocument = {
  /** Device URI. Streamed at upload time, never read into memory. */
  uri: string;
  fileName: string;
  mimeType: string | null;
  sizeBytes: number | null;
  uploadKey?: string;
  /** Browser `File` from the web picker. Required for `FormData` on web. */
  file?: File;
};

/** What Operations asks a shop for, in gridgo-api's own `documentType` codes. */
export type DocumentKind = VerificationDocumentType;

export type SignupDraft = {
  shopName: string;
  contactName: string;
  email: string;
  phone: string;
  /** Never persisted — see the note above. */
  password: string;
  pin: ShopPin | null;
  /** Category codes, best first. Position is the rank. */
  categoryCodes: string[];
  /** Stable enroll key for this draft. Papers are collected after the account exists. */
  enrollKey: string;
  /**
   * Who handles the jobs (report F315793B). Saved to GRIDGO's team settings
   * right after the account opens; "me_and_staff" then opens the Team screen.
   */
  jobsHandledBy?: "just_me" | "me_and_staff";
  documents: Partial<Record<DocumentKind, PickedDocument>>;
  /**
   * Guided sign-up's step 0, held here until there is a session to save it
   * with (gridgo-api `docs/SUPPLIER_SIGNUP_API.md`).
   */
  eligibility?: Eligibility;
  /** A manager's owner. Saved with the shop step. */
  ownerPhone?: string;
  /** The optional shop logo, uploaded once the shop exists. */
  logo?: PickedDocument | null;
};

export const EMPTY_SIGNUP_DRAFT: SignupDraft = {
  shopName: "",
  contactName: "",
  email: "",
  phone: "",
  password: "",
  pin: null,
  categoryCodes: [],
  enrollKey: "",
  jobsHandledBy: "just_me",
  documents: {},
  eligibility: EMPTY_ELIGIBILITY,
  ownerPhone: "",
  logo: null,
};

type SignupDraftState = {
  draft: SignupDraft;
  hydrated: boolean;
  /** Review can return a Clerk refusal to the password field. Never persisted. */
  passwordError: string | null;
  patch: (next: Partial<SignupDraft>) => void;
  setDocument: (kind: DocumentKind, document: PickedDocument | null) => void;
  clear: () => void;
  markHydrated: () => void;
};

export const useSignupDraft = create<SignupDraftState>()(
  persist(
    (set) => ({
      draft: EMPTY_SIGNUP_DRAFT,
      hydrated: false,
      passwordError: null,
      patch: (next) => set((s) => ({
        draft: { ...s.draft, ...next },
        passwordError: next.password === undefined ? s.passwordError : null,
      })),
      setDocument: (kind, document) =>
        set((s) => {
          const documents = { ...s.draft.documents };
          if (document) documents[kind] = document;
          else delete documents[kind];
          return { draft: { ...s.draft, documents } };
        }),
      clear: () => set({ draft: EMPTY_SIGNUP_DRAFT, passwordError: null }),
      markHydrated: () => set({ hydrated: true }),
    }),
    {
      name: "gridgo.supplier.signupDraft",
      storage: createPersistStorage<SignupDraftState>(),
      partialize: (state) =>
        ({
          draft: { ...state.draft, password: "" },
        }) as SignupDraftState,
      // Runs whether or not anything was stored, so a first launch also reaches
      // the hydrated state instead of waiting forever.
      onRehydrateStorage: () => () => {
        useSignupDraft.getState().markHydrated();
      },
    },
  ),
);
