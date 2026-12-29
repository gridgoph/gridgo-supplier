#!/usr/bin/env node
/**
 * Uploads a Play bundle to a testing track with its release notes, in one edit.
 *
 * The release job used to hand the bundle to `eas submit`, which queued it on
 * Expo's shared submit workers for up to an hour and carried no notes, so a
 * run that timed out left a release on Play with nothing to say what changed.
 * Now this script talks to the Google Play Developer API's edits flow itself:
 * it opens an edit, uploads the .aab, sets the track release (completed, that
 * versionCode, the en-US notes) and commits, then reads the notes back in a
 * fresh edit. The bundle and its notes land together or not at all.
 *
 *   node scripts/play-release-notes.mjs
 *
 * Reads from the environment:
 *   PLAY_SERVICE_ACCOUNT_KEY_PATH   the service-account JSON (a mode-600 temp file)
 *   PLAY_PACKAGE                    the app's package name
 *   PLAY_VERSION_CODE               the bundle's versionCode
 *   PLAY_VERSION                    the version name, for picking its What's new
 *   PLAY_BUNDLE_PATH                the .aab to upload; without it, only the notes
 *                                   are set on a release Play already has
 *   PLAY_TRACK                      optional, default "alpha" (closed testing)
 *
 * The notes are the app's own What's new for that version, the same lines the
 * update prompt shows (scripts/whats-new.js): newest change first, whole lines
 * only, within Play's 500-character limit for en-US.
 *
 * Plain Node with no dependencies. The key and the access token never reach
 * the log: errors carry an HTTP status and Google's own message only.
 */
import { Buffer } from "node:buffer";
import { createSign } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const whatsNew = require("./whats-new.js");

/** Play's limit for one language's release notes. */
export const PLAY_NOTES_LIMIT = 500;
export const NOTES_LANGUAGE = "en-US";
const MORE = "And more improvements in this version.";
const FALLBACK = "Fixes and improvements.";
const SCOPE = "https://www.googleapis.com/auth/androidpublisher";
const API = "https://androidpublisher.googleapis.com/androidpublisher/v3/applications";
const UPLOAD_API = "https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications";
export const DEFAULT_TRACK = "alpha";

/** Characters as Play counts them, not UTF-16 units. */
const length = (text) => [...text].length;

/**
 * The notes text for some What's new lines: newest first (the files are oldest
 * pull request first), one "• " line each, whole lines only. When some do not
 * fit, the last line says there is more, so a tester never reads a cut line.
 */
export function releaseNotesText(notes, limit = PLAY_NOTES_LIMIT) {
  const lines = [...notes].reverse().map((note) => `• ${note.trim()}`).filter((line) => line.length > 2);
  if (lines.length === 0) return FALLBACK;
  const kept = [];
  for (const [index, line] of lines.entries()) {
    const remaining = index < lines.length - 1;
    const next = [...kept, line];
    const room = remaining ? [...next, `• ${MORE}`] : next;
    if (length(room.join("\n")) > limit) {
      // This line does not fit with the "more" line after it. Stop here.
      return [...kept, `• ${MORE}`].join("\n");
    }
    kept.push(line);
  }
  return kept.join("\n");
}

/**
 * That version's What's new lines: the pending notes when this build carries
 * them, else the newest release WHATS_NEW.md records (a build made right after
 * a release ships those changes too). `releaseHistory` is newest first.
 */
export function notesForVersion(root, version) {
  const [newest] = whatsNew.releaseHistory(root, version);
  return newest ? newest.notes : [];
}

/** The track update: the release with that versionCode gets the notes, the others are left as they are. */
export function withReleaseNotes(track, versionCode, text) {
  const code = String(versionCode);
  const releases = track.releases ?? [];
  const target = releases.find((release) => (release.versionCodes ?? []).map(String).includes(code));
  if (!target) {
    throw new Error(`the ${track.track} track has no release with versionCode ${code}`);
  }
  return {
    track: track.track,
    releases: releases.map((release) =>
      release === target ? { ...release, releaseNotes: [{ language: NOTES_LANGUAGE, text }] } : release,
    ),
  };
}

/** The notes on the release with that versionCode, or null. */
export function notesOnRelease(track, versionCode) {
  const code = String(versionCode);
  const release = (track.releases ?? []).find((r) => (r.versionCodes ?? []).map(String).includes(code));
  return release?.releaseNotes?.find((note) => note.language === NOTES_LANGUAGE)?.text ?? null;
}

const base64url = (value) => Buffer.from(value).toString("base64url");

/** A signed service-account assertion (RFC 7523), exchanged for an access token. */
export function serviceAccountAssertion(key, now = Math.floor(Date.now() / 1000)) {
  const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = base64url(
    JSON.stringify({
      iss: key.client_email,
      scope: SCOPE,
      aud: key.token_uri || "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 600,
    }),
  );
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${claims}`);
  return `${header}.${claims}.${signer.sign(key.private_key, "base64url")}`;
}

async function accessToken(key, transport) {
  const response = await transport(key.token_uri || "https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: serviceAccountAssertion(key),
    }).toString(),
  });
  // Only the status: the body of a token response is the token itself.
  if (!response.ok) throw new Error(`Google refused the service account (HTTP ${response.status})`);
  const { access_token: token } = await response.json();
  if (!token) throw new Error("Google sent no access token");
  return token;
}

/**
 * One Play API call. A JSON body goes to the API as JSON; `{ upload }` sends
 * those bytes to the media upload endpoint instead.
 */
function playClient(token, transport, packageName) {
  return async (method, path, body, { upload } = {}) => {
    const url = upload
      ? `${UPLOAD_API}/${encodeURIComponent(packageName)}${path}${path.includes("?") ? "&" : "?"}uploadType=media`
      : `${API}/${encodeURIComponent(packageName)}${path}`;
    const response = await transport(url, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": upload ? "application/octet-stream" : "application/json",
      },
      ...(upload ? { body: upload } : body ? { body: JSON.stringify(body) } : {}),
    });
    const text = await response.text();
    if (!response.ok) {
      let message = "";
      try {
        message = JSON.parse(text).error?.message ?? "";
      } catch {
        // Not JSON; say nothing more than the status.
      }
      const error = new Error(`Play API ${method} ${path.replace(/edits\/[^/:]+/, "edits/…")}: HTTP ${response.status}${message ? ` ${message}` : ""}`);
      error.status = response.status;
      error.playMessage = message;
      throw error;
    }
    // Empty tracks return HTTP 204. A blank 200 is not a release summary.
    if (!text && response.status !== 204 && path.endsWith("/releases")) {
      throw new Error("Play returned an empty review status");
    }
    return text ? JSON.parse(text) : {};
  };
}

/** The track update for a new bundle: one completed release of that versionCode, carrying the notes. */
export function bundleRelease(track, versionCode, text) {
  return {
    track,
    releases: [
      {
        versionCodes: [String(versionCode)],
        status: "completed",
        releaseNotes: [{ language: NOTES_LANGUAGE, text }],
      },
    ],
  };
}

// The review queue belongs to the entire app, including custom tracks.
// Read it before uploading any bundle or modifying release notes.
async function checkReviews(play, editId) {
  const { tracks } = await play("GET", `/edits/${editId}/tracks`);
  if (!Array.isArray(tracks) || !tracks.length) throw new Error("Play returned no tracks to check");
  for (const { track } of tracks) {
    if (typeof track !== "string" || !track.trim()) throw new Error("Play returned a track without a name");
    const result = await play("GET", `/tracks/${encodeURIComponent(track)}/releases`);
    if (!result || typeof result !== "object" || Array.isArray(result) || Object.keys(result).some((key) => key !== "releases")) {
      throw new Error(`Cannot verify the Play release list on ${track}`);
    }
    const { releases = [] } = result;
    if (!Array.isArray(releases)) throw new Error(`Cannot read Play releases on ${track}`);
    for (const { releaseLifecycleState: state } of releases) {
      if (state === "RELEASE_LIFECYCLE_STATE_IN_REVIEW" || state === "RELEASE_LIFECYCLE_STATE_QUEUED") {
        throw new Error(`Play has a release in review or queued for review on ${track}. Try again after review.`);
      }
      if (!["DRAFT", "NOT_SENT_FOR_REVIEW", "APPROVED_NOT_PUBLISHED", "NOT_APPROVED", "PUBLISHED"]
        .some((name) => state === `RELEASE_LIFECYCLE_STATE_${name}`)) {
        throw new Error(`Cannot verify the Play release state on ${track}`);
      }
    }
  }
}

async function commit(play, editId) {
  // A review may start during upload. Play's default would cancel it.
  const path = `/edits/${editId}:commit?changesInReviewBehavior=ERROR_IF_IN_REVIEW`;
  try {
    await play("POST", path);
  } catch (error) {
    // Play asks for this flag on an app whose changes go to review in a batch.
    if (error.status !== 400 || !/changesNotSentForReview/i.test(error.playMessage ?? "")) throw error;
    await play("POST", `${path}&changesNotSentForReview=true`);
  }
}

/** Discard our uncommitted edit on any failure, including a review starting mid-upload. */
async function inEdit(play, change) {
  const edit = await play("POST", "/edits");
  try {
    await checkReviews(play, edit.id);
    await change(edit.id);
    await commit(play, edit.id);
  } catch (error) {
    await play("DELETE", `/edits/${edit.id}`).catch(() => {});
    throw error;
  }
}

/** The notes Play holds for that release, read in a fresh edit that is then thrown away. */
async function readBack(play, track, versionCode) {
  const check = await play("POST", "/edits");
  try {
    return notesOnRelease(await play("GET", `/edits/${check.id}/tracks/${track}`), versionCode);
  } finally {
    await play("DELETE", `/edits/${check.id}`).catch(() => {});
  }
}

/**
 * Sets the notes on the release, commits, and reads them back in a fresh edit.
 * Returns the notes Play now holds for that release.
 */
export async function setPlayReleaseNotes({ key, packageName, versionCode, track = DEFAULT_TRACK, text }, transport = fetch) {
  const play = playClient(await accessToken(key, transport), transport, packageName);
  await inEdit(play, async (editId) => {
    const current = await play("GET", `/edits/${editId}/tracks/${track}`);
    await play("PUT", `/edits/${editId}/tracks/${track}`, withReleaseNotes(current, versionCode, text));
  });
  return readBack(play, track, versionCode);
}

/**
 * Uploads the bundle, makes it the track's completed release with the notes,
 * and commits, all in one edit; then reads the notes back in a fresh edit.
 * `bundle` is the .aab's bytes. Returns the notes Play now holds for that release.
 */
export async function publishPlayBundle(
  { key, packageName, versionCode, track = DEFAULT_TRACK, text, bundle },
  transport = fetch,
) {
  const play = playClient(await accessToken(key, transport), transport, packageName);
  await inEdit(play, async (editId) => {
    const uploaded = await play("POST", `/edits/${editId}/bundles`, undefined, { upload: bundle });
    if (String(uploaded.versionCode) !== String(versionCode)) {
      throw new Error(`Play read versionCode ${uploaded.versionCode} from the bundle, not ${versionCode}`);
    }
    await play("PUT", `/edits/${editId}/tracks/${track}`, bundleRelease(track, versionCode, text));
  });
  return readBack(play, track, versionCode);
}

async function main() {
  const env = process.env;
  for (const name of ["PLAY_SERVICE_ACCOUNT_KEY_PATH", "PLAY_PACKAGE", "PLAY_VERSION_CODE", "PLAY_VERSION"]) {
    if (!env[name]) throw new Error(`${name} is not set`);
  }
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const text = releaseNotesText(notesForVersion(root, env.PLAY_VERSION));
  const key = JSON.parse(readFileSync(env.PLAY_SERVICE_ACCOUNT_KEY_PATH, "utf8"));
  const track = env.PLAY_TRACK || DEFAULT_TRACK;
  const release = { key, packageName: env.PLAY_PACKAGE, versionCode: env.PLAY_VERSION_CODE, track, text };

  // About 110 MB: read whole, the way the key and notes are read.
  const stored = env.PLAY_BUNDLE_PATH
    ? await publishPlayBundle({ ...release, bundle: readFileSync(env.PLAY_BUNDLE_PATH) })
    : await setPlayReleaseNotes(release);
  if (stored !== text) {
    throw new Error(`Play does not show the notes on versionCode ${env.PLAY_VERSION_CODE} after the commit`);
  }
  if (env.PLAY_BUNDLE_PATH) {
    console.log(`Uploaded versionCode ${env.PLAY_VERSION_CODE} to the ${track} track as a completed release.`);
  }
  console.log(`Release notes (${NOTES_LANGUAGE}, ${length(text)} characters) are on versionCode ${env.PLAY_VERSION_CODE} in the ${track} track, read back from Play:`);
  console.log(text);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`::error::${error.message}`);
    process.exit(1);
  });
}
