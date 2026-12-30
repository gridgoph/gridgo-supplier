import { router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { AppState, Platform } from "react-native";

import { useLiveRefresh } from "@/hooks/useLiveRefresh";
import { stillSetupOwner } from "@/hooks/useSetupShop";
import { getShopPhotos, updateShopPhotos } from "@/lib/api";
import { ApiError, apiErrorCode } from "@/lib/apiErrors";
import { newUploadItem, uploadFile, uploadProgressLine } from "@/lib/files";
import { liveGeneration } from "@/lib/live";
import { HELD_READ_MAX_AGE_MS, PHOTO_LINK_MARGIN_MS, photoLinkExpiry } from "@/lib/photoLinks";
import { serverNow } from "@/lib/serverClock";
import { choosePhoto, discardPickedCopy, takePhoto } from "@/lib/pickFile";
import { needsFront, PHOTO_SLOTS, photoPatch, readAlbum, type Album, type PhotoDraft, type Slot } from "@/lib/shopPhotos";
import { useSession } from "@/store/session";
import { askConfirm, askPick } from "@/store/sheets";
import { useToasts } from "@/store/toasts";

export const photoLabel = { front: "Shopfront", inside: "Inside", work: "Your work" };
const RENEW_RETRY_MS = 15_000;

export function useShopPhotos(shopId: string) {
  const [album, setAlbum] = useState<Album | null>(null);
  const [draft, setDraft] = useState<PhotoDraft>({});
  const [error, setError] = useState("");
  const [stale, setStale] = useState(false);
  const [progress, setProgress] = useState("");
  const edits = useRef<PhotoDraft>({});
  const editedVersion = useRef<number | null>(null);
  // A rejected version is unusable even after Undo removes the last edit.
  const minimumVersion = useRef(0);
  const sequence = useRef(0);
  const reading = useRef<number | null>(null);
  const focused = useRef(false);
  const savedGeneration = useRef<number | null>(null);
  const picking = useRef(false);
  const saving = useRef<AbortController | null>(null);
  const current = useCallback((generation: number) =>
    generation === liveGeneration() && stillSetupOwner(shopId), [shopId]);

  useEffect(() => () => {
    ++sequence.current;
    saving.current?.abort();
    for (const item of Object.values(edits.current)) if (item) void discardPickedCopy(item);
  }, []);

  const clearEdits = useCallback(() => {
    for (const item of Object.values(edits.current)) if (item) void discardPickedCopy(item);
    editedVersion.current = null;
    edits.current = {};
    setDraft(edits.current);
  }, []);

  const refresh = useCallback(async (discard?: PhotoDraft) => {
    const generation = liveGeneration();
    if (!focused.current || saving.current || !current(generation)) return;
    const ticket = ++sequence.current;
    reading.current = ticket;
    try {
      const next = readAlbum(await getShopPhotos(), shopId);
      if (ticket !== sequence.current || !current(generation)) return;
      if (next.version < minimumVersion.current) {
        setError("Couldn’t refresh your shop photos. Try again.");
        return;
      }
      minimumVersion.current = next.version;
      // Only discard the exact draft the owner chose to replace, after a valid read.
      if (discard === edits.current) clearEdits();
      setAlbum(next);
      const conflict = editedVersion.current !== null && editedVersion.current !== next.version;
      setStale(conflict);
      if (conflict || editedVersion.current === null) setError("");
    } catch (err) {
      if (ticket !== sequence.current || !current(generation)) return;
      if (err instanceof ApiError && [403, 404].includes(err.status)) {
        setAlbum(null);
        setError("Shop photos aren’t available for this account.");
        void useSession.getState().refresh();
      } else setError("Couldn’t refresh your shop photos. Check your connection and try again.");
    } finally {
      if (reading.current === ticket) reading.current = null;
    }
  }, [clearEdits, current, shopId]);
  const load = useCallback(() => refresh(), [refresh]);

  const [foreground, setForeground] = useState(true);
  const [clockTick, checkExpiry] = useReducer((n: number) => n + 1, 0);
  useFocusEffect(useCallback(() => {
    focused.current = true;
    setForeground(true);
    const saved = savedGeneration.current;
    savedGeneration.current = null;
    if (saved !== null && current(saved)) router.back();
    else void load();
    const sub = AppState.addEventListener("change", (state) => {
      setForeground(state === "active");
      if (state === "active") {
        // Re-evaluate photoUrl immediately, even if the network is still down.
        checkExpiry();
        void load();
      }
    });
    return () => {
      focused.current = false;
      ++sequence.current;
      sub.remove();
    };
  }, [current, load]));
  useLiveRefresh(["catalog", "identity", "settings"], load);

  // Expiry must redraw the editor and map pin even if renewal is blocked or offline.
  const now = serverNow().getTime();
  const expiries = album?.photos.map(photoLinkExpiry) ?? [];
  const nextExpiry = Math.min(...expiries.filter((at): at is number => at !== null && at > now));
  useEffect(() => {
    if (!Number.isFinite(nextExpiry)) return;
    const delay = Math.max(0, nextExpiry - serverNow().getTime());
    const expiry = setTimeout(checkExpiry, Math.min(delay, HELD_READ_MAX_AGE_MS));
    return () => clearTimeout(expiry);
  }, [nextExpiry, clockTick]);

  // Only an album read can renew the links. A new album replaces this schedule.
  useFocusEffect(useCallback(() => {
    if (!foreground || !album?.photos.length) return;
    const now = serverNow().getTime();
    const delay = Math.min(HELD_READ_MAX_AGE_MS, ...album.photos.map((photo) => {
      const expiry = photoLinkExpiry(photo);
      if (!photo.downloadUrl || expiry === null) return RENEW_RETRY_MS;
      return expiry - now - PHOTO_LINK_MARGIN_MS;
    }));
    let stopped = false;
    let timer = setTimeout(renew, Math.max(RENEW_RETRY_MS, delay));
    async function renew() {
      if (reading.current === null) await load();
      // A failed read or a save in progress leaves the same album in place.
      if (!stopped) timer = setTimeout(renew, RENEW_RETRY_MS);
    }
    return () => { stopped = true; clearTimeout(timer); };
  }, [album, foreground, load]));

  function change(slot: Slot, item: PhotoDraft[Slot]) {
    if (!album || !focused.current || saving.current || !stillSetupOwner(shopId)) return;
    if (item !== undefined && stale) return;
    const previous = edits.current[slot];
    if (previous) void discardPickedCopy(previous);
    const next = { ...edits.current, [slot]: item };
    if (item === undefined) delete next[slot];
    edits.current = next;
    if (!Object.keys(next).length) {
      editedVersion.current = null;
    } else editedVersion.current ??= album.version;
    setStale((editedVersion.current ?? album.version) < minimumVersion.current);
    setDraft(next);
    setError("");
  }

  async function pick(slot: Slot) {
    const generation = liveGeneration();
    if (!album || stale || album.version < minimumVersion.current || !focused.current ||
        !current(generation) || picking.current || saving.current) return;
    const startingDraft = edits.current;
    picking.current = true;
    try {
      const choice = Platform.OS === "web" ? "library" : await askPick({
        title: photoLabel[slot], selected: null,
        options: [{ value: "camera", label: "Take a photo" }, { value: "library", label: "Choose from photos" }],
      });
      if (!choice || !focused.current || !current(generation)) return;
      const result = await (choice === "camera" ? takePhoto() : choosePhoto());
      if (!current(generation) || !focused.current || startingDraft !== edits.current) {
        if (result.ok) void discardPickedCopy(result.document);
        return;
      }
      if (result.ok) change(slot, newUploadItem({ key: slot, ...result.document }));
      else if (!result.cancelled) setError("Allow camera access in Settings or choose a photo from your library.");
    } catch {
      if (current(generation)) setError("Couldn’t open the photo. Choose another picture.");
    } finally {
      picking.current = false;
    }
  }

  async function save() {
    const generation = liveGeneration();
    if (!album || !focused.current || !current(generation) || saving.current || picking.current ||
        stale || !Object.keys(draft).length || needsFront(album, draft)) return;
    if (Object.values(draft).includes(null)) {
      const confirmed = await askConfirm({
        question: "Remove the selected shop photos?",
        consequence: "This also removes any approved versions from the map.",
        confirmLabel: "Remove and save", cancelLabel: "Keep editing", destructive: true,
      });
      if (!confirmed || !focused.current || !current(generation) || saving.current || picking.current) return;
    }
    // A picker or a removal prompt may outlive the version it was opened on.
    if (draft !== edits.current || editedVersion.current !== album.version || album.version < minimumVersion.current) return;
    ++sequence.current;
    const controller = new AbortController();
    saving.current = controller;
    const active = () => current(generation) && !controller.signal.aborted;
    setError("");
    const next = { ...draft };
    try {
      const uploads = PHOTO_SLOTS.filter((slot) => draft[slot] && !draft[slot]?.fileId);
      for (const [index, slot] of uploads.entries()) {
        const item = draft[slot]!;
        setProgress(uploadProgressLine(index, uploads.length, null));
        const result = await uploadFile(item, "shop_photo", (fraction) => {
          if (active()) setProgress(uploadProgressLine(index, uploads.length, fraction));
        }, { signal: controller.signal });
        if (!active()) return;
        if (!result.ok) {
          setError(photoLabel[slot] + " — " + result.error);
          return;
        }
        next[slot] = { ...item, fileId: result.fileId };
        edits.current = { ...next };
        setDraft(edits.current);
      }
      setProgress("Saving photos…");
      const saved = readAlbum(await updateShopPhotos(photoPatch(album, next)), shopId);
      if (!active()) return;
      if (saved.version <= album.version) throw new Error("Invalid saved album version");
      minimumVersion.current = saved.version;
      setAlbum(saved);
      clearEdits();
      useToasts.getState().show({
        id: "shop-photos-" + saved.version, title: "Shop photos saved",
        body: Object.values(next).some(Boolean) ? "GRIDGO will check your new photos before they appear on the map." : "Selected photos removed.",
      });
      if (focused.current) router.back();
      else savedGeneration.current = generation;
    } catch (err) {
      if (!active()) return;
      const code = apiErrorCode(err);
      if (code === "shop_photos_stale") {
        minimumVersion.current = album.version + 1;
        setStale(true);
      } else if (code === "file_not_found") setError("A photo is no longer available. Choose the new photos again.");
      else if (code === "shop_front_required") setError("Add a shopfront photo first, or remove all photos.");
      else setError("Couldn’t save your photos. Check your connection and try again.");
    } finally {
      saving.current = null;
      setProgress("");
    }
  }

  function reload() {
    void refresh(edits.current);
  }

  return { album, draft, progress, error, stale, pick, change, save, reload, load };
}
