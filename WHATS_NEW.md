# What's new in GRIDGO Supplier

Each GRIDGO Supplier release carries a short list of plain-language notes. The app shows them in the update prompt and on the update card in Alerts, under "What's new in <version>", and keeps every release below in Account > What's new.

Each release heading carries a label for the kind of release, in brackets:

- **New feature**: the release adds something a shop can now do.
- **Improvement**: something a shop already did works or reads better.
- **Fix**: something that was broken now works.

A release takes the biggest kind among its notes (see [`whats-new/README.md`](whats-new/README.md)). The version numbers stay as CI writes them; the label is not part of the version. There is no beta channel, so there is no Beta label.

Nothing here is technical or private. A shop reads it on its phone.

## Unreleased

Changes that have merged but are not released yet. Each one is a file in [`whats-new/`](whats-new/README.md). When a release ships, `.github/workflows/android-release.yml` does two things:

- It copies these notes into the release body, under `## What's new`.
- It moves them below, under that version's heading.

<!-- CI adds each release below this line. -->

## 1.0.834 (Fix)

- Money keeps your Month tap while refreshing, reloads balances on Try again, and holds space while balances first load.
- On cash jobs, an approved extra now says GRIDGO pays it to you separately, and whether it is paid yet.
- Accept this job no longer says the client paid before they have; cash jobs say cash is paid at pickup or delivery.
- Delivered, paid-out and cancelled jobs move to Finished in All jobs and show when they were delivered.
- A refused pickup PIN now shows right under the PIN boxes and scrolls into view, even at large text.
- On a job card at large text, the status chip moves under the title instead of cutting it short.
- A long order number now wraps inside its tag on a job card instead of running past it.
- In Schedule at large text, a job's time moves above it so its name and tags show in full.

## 1.0.799 (Fix)

- Invites open the right shop. Switch shops from Team and finish password checks without leaving the app.

## 1.0.791 (Fix)

- Money opens right away as your figures load. My shop keeps a gap below the header as you scroll.

## 1.0.764 (Fix)

- Money now leaves cancelled jobs out of your launch bonus total and job count.
- Job details show readable material names, and Express offers say when the time to answer has run out.

## 1.0.754 (Fix)

- Use your existing GRIDGO client account to open a shop or join a shop’s team.

## 1.0.746 (Improvement)

- Fixes and improvements.

## 1.0.738 (Improvement)

- Earnings and Money now explain how GRIDGO pays what is ready from your jobs to your payout QR.
- The sun and moon switch stays rounded when you change between light and dark screens.

## 1.0.730 (Fix)

- Add a product now says when your services did not load, instead of asking you to add a service you already offer.

## 1.0.723 (New feature)

- Closed shops can see nearby clients waiting to print and open for 1 hour, 3 hours, or the rest of the day.
- A client can knock while you are closed: see the job, then take it or say not today.
- Shop status now lets owners turn Clients waiting pings, night pings, and night knocks on or off independently.

## 1.0.702 (Fix)

- Product pages now show saved prices, chosen units, minimum orders, and "Price check today" while pending.

## 1.0.695 (Fix)

- Saving new products and opening one no longer closes the app on Android, and "Live" shows only when clients can order.

## 1.0.689 (Fix)

- Accepted Express jobs waiting for payment now stay visible on Jobs and All jobs, with quick access to client chat.

## 1.0.679 (New feature)

- Express jobs now show client design links below print files, and new Express offers note when a link is attached.

## 1.0.673 (Fix)

- Express now shows the real time to accept a job, and Try again on phone notifications works without a restart.

## 1.0.667 (Improvement)

- My shop and Products now use the standard top bar with back navigation, and Sign out is right on the Team tab.

## 1.0.658 (Improvement)

- Coming back to the app after switching away loads faster and uses less mobile data.

## 1.0.652 (Improvement)

- On Android, the board reconnects by itself after a connection drops silently, instead of waiting for a restart.
- Photos you send now upload much faster, and every upload shows how far it has got.

## 1.0.645 (Fix)

- A new shop no longer loses its connection to GRIDGO until restart after a sign-in refresh gets stuck.

## 1.0.623 (Fix)

- "It's ready" on Express now says when it waits on the payment check, with Check again where needed.

## 1.0.605 (Fix)

- The Start production button stays on screen on small phones, and jobs say when payment is still being checked.

## 1.0.595 (New feature)

- Express jobs: review a client's new file before printing, and tap Start printing to open the file.
- When a student asks your shop for prints you have no price for, set your own prices within a minute.

## 1.0.578 (New feature)

- On a new Express order, tap Discuss price to agree a higher price with the client in chat.

## 1.0.570 (Improvement)

- Clearer shop hours, job tags that say what you need to do, and Express that says when no product takes it.

## 1.0.560 (New feature)

- Blueprint and plan listings can take Express. Price each plan type and size you print, per sheet.

## 1.0.554 (Fix)

- Choose print layouts when you turn on Express for documents. Jobs shows any listing that still needs layouts.
- Proof uploads show the 100 MB limit as soon as you choose a file that's too large.

## 1.0.548 (Fix)

- Larger uploads show when GRIDGO is checking the file and let you retry a dropped connection without choosing it again.

## 1.0.543 (Fix)

- Job alerts are more reliable after you reopen GRIDGO on iPhone.

## 1.0.538 (Improvement)

- The daily tester check-in and its reminders have ended.

## 1.0.532 (New feature)

- A new Express job now opens a full-screen alert with a 60-second countdown, a sound, and Accept or Decline.
- When a client taps I'm on my way, you see who is coming and hand over with their 6-digit pickup PIN.
- Messages is one shared inbox for your team: who replied, who is waiting, and extras agreed in chat.
- New Leaderboards tab for owners: see your rank among shops near you this week or month, and what makes up your score.
- Opening a shop is one short line: set your prices, hours and payout QR. Older shops see one missing item at a time.
- Team: add a manager or staff with a role QR, and join a shop's team from the welcome screen.
- Money shows your weekly settlement, Jobs says when missed jobs paused your shop, and job alerts let you open for now.
- A shop that only prints Express documents sees a nudge on Jobs to add the other things it prints.

## 1.0.507 (Fix)

- Buttons dim when you tap them again, and week days and small close buttons keep their size on phones.

## 1.0.501 (New feature)

- You can sign in with Facebook once GRIDGO turns it on. A Facebook without an email adds one with a code.
- My shop opens again on Android with your products in a row, and a product it cannot show no longer closes the app.

## 1.0.493 (New feature)

- Print from home: sign up as a home printer, get to Starter, and go online for document jobs from To do.

## 1.0.489 (New feature)

- Group orders show who each print is for, so you can pack and label one bundle per person.

## 1.0.481 (New feature)

- Sign up a document shop in about 5 minutes: six short steps, and you can stop and pick up where you left off.

## 1.0.475 (New feature)

- Money shows what GRIDGO owes you and what you owe, the 4 PM payout, Pay GRIDGO and your launch bonus.
- Add a product in three steps: tick what you make, type full prices, pick a ready time. Or send GRIDGO your price list.

## 1.0.467 (New feature)

- Take jobs before GRIDGO verifies your shop. Send your ID and permit any time from To do or Money.

## 1.0.461 (New feature)

- Add staff by link, QR or a 4-digit PIN, and see your team, its weekly mission and who is fastest.

## 1.0.454 (New feature)

- My shop shows an Open or Closed sign, your products, and a Shop status sheet for Express, night jobs, pings and pause.

## 1.0.448 (New feature)

- Express jobs take three taps: Accept, It's ready, and the client's code. New tabs: To do, Messages, Money, My shop.
- It's ready on an Express job already printing now marks it ready instead of asking for photos.

## 1.0.440 (New feature)

- Take Express print orders: answer within 5 minutes, then hand over with the client's pickup code.

## 1.0.433 (New feature)

- Place your shop pin with Use my location: the map shows how close your phone got, then you drag it onto your door.

## 1.0.425 (Improvement)

- Shop location search stays inside Davao City, and the map zooms in close so you can drag the pin onto your door.

## 1.0.417 (Fix)

- Update notifications now wait until the new version is available on Google Play or TestFlight.

## 1.0.412 (New feature)

- Android shops can join the Google Play test from a Home card in a few taps.
- Staff removed from a team are signed out at once. Jobs show who did what. Owners can make a new invite code.

## 1.0.405 (New feature)

- Owners can add staff by QR, link, email or phone. Staff take and run orders without seeing prices or earnings.
- Home shows your jobs sooner, even when board details or alerts take longer to load.

## 1.0.393 (Improvement)

- Google Play installs can now offer an update in the app, with a restart when you are ready.

## 1.0.388 (New feature)

- Google Play testers see a daily check-in on Home, with a 7 PM reminder.
- Give any day its own opening and closing time, such as a half-day Saturday, in Shop hours.

## 1.0.376 (New feature)

- When GRIDGO asks for it, scan or upload your own receipt for an order before calling a rider.
- Offer a paid sample on a listing, and see "Sample" and "Batch from sample" jobs with the approved sample to match.
- Mark a job ready after dispatch closes and the app now says when riders can pick it up.

## 1.0.369 (New feature)

- When GRIDGO asks for it, scan or upload your own receipt for an order before calling a rider.
- Offer a paid sample on a listing, and see "Sample" and "Batch from sample" jobs with the approved sample to match.

## 1.0.364 (Improvement)

- Job steps now lead with your pay, due date and the one thing to do now, with the details a tap away.
- Jobs now show only your own ready-by date, and the last payout part names the window to report a problem.

## 1.0.351 (Fix)

- Sign-up states the real 15-character password rule, shop hours time lists scroll, and Account shows your contact.

## 1.0.347 (Fix)

- Maps work again on phones, with Apple sign-in and push notifications restored on iPhone.

## 1.0.341 (Improvement)

- Listing prices keep exact centavos, and changing production time preserves your bulk breaks and speeds.
- Move any sample photo earlier or later to arrange the order clients see.

## 1.0.332 (New feature)

- Deleting an account on iPhone now also disconnects Sign in with Apple from the app.

## 1.0.324 (Improvement)

- Job offers and late-job notices now say plainly that a late finish gets a warning only, with no money taken.
- The Supplier Agreement now says plainly that late finishes get warnings only and no money is taken.
- Accreditation papers sent from the app now reach Operations instead of failing to send.

## 1.0.318 (New feature)

- Set how long a listing takes in one question, Same day or Days, and see the dates clients will be offered.
- A tight-deadline offer is marked on Home, and its accept screen no longer warns of a deduction during the pilot.

## 1.0.304 (New feature)

- New jobs with a tight deadline say so before you accept, and you can decline them with a reason at no penalty.
- You can add up to three screenshots when you report a problem, so Operations sees what you saw.

## 1.0.298 (Fix)

- A job the client paid in full now says "Client paid in full" instead of "Downpayment in".

## 1.0.293 (Fix)

- Signing in with an account that is not a shop now says so on Sign in, and the emailed code is called a code.

## 1.0.288 (New feature)

- New Performance page: late-finish notices, warnings, on-time rate and Top Pick. Warnings only, no money taken.

## 1.0.283 (New feature)

- Message the client about a job through GRIDGO, and see exactly what the client approved.

## 1.0.277 (Fix)

- When the rider hangs up, your call now says the rider ended it and how long it lasted, not a lost connection.

## 1.0.271 (New feature)

- Hardbound jobs show the cover choice and spine text the client gave, with a preview of the spine.

## 1.0.266 (Improvement)

- Alerts opens straight away on what you last saw, and stays quick with a long inbox.

## 1.0.261 (Fix)

- On iPhone, sheets now reach the bottom of the screen without an empty gap under the buttons.

## 1.0.256 (Fix)

- Jobs and listings have a back button again on iPhone, and Alerts shows only the updates for how you installed the app.

## 1.0.251 (New feature)

- Price per-page work by how much strong colour each page has, and send a colour correction for the client to approve.

## 1.0.247 (Fix)

- On iPhone, the bottom tabs have room above them, so lists no longer run into the icons.

## 1.0.239 (Fix)

- Update notices now open Google Play or TestFlight, and arrive only once your store has the new version.

## 1.0.234 (New feature)

- Turn on Express for a listing so clients can pick any deadline from today. Express jobs carry a tag.

## 1.0.230 (New feature)

- Add as many proof photos as you like to each payout part, pick several at once, and see each photo once.

## 1.0.221 (New feature)

- Read GRIDGO's terms in Account, agree to them when they change, and ask to see, fix or delete your data.
- Set production time in hours for same-day jobs, and see what a job still needs before it can be packaged.
- Messages from your rider and Operations ring on your phone, and tapping one opens that conversation.
- Newer jobs: send finished photos for review, then pack in front of the rider once the unpacked check passes.
- A job now lists every file and design link the client sent for each item, with their labels and the main file marked.
- Read and tick a client's special instructions before accepting, and ask for a change when they cost more.
- Set your open days and hours, closure dates, close for a while, or stay open later today.
- Mark which print layouts a listing offers, and see the client's chosen layout and page fit on each job.
- Jobs show the exact colours the client named, beside the colours GRIDGO read from each file.

## 1.0.197 (Fix)

- Photos sent to Operations in chat now upload correctly on Android.
- Finished jobs no longer show due or late countdowns, and missing client dates no longer appear in job headers.

## 1.0.190 (Improvement)

- Document jobs show the pages selected for printing, the full file count, and pages per copy.
- Jobs cards now show when your shop must have the job ready, with due and late wording based on that date.

## 1.0.183 (New feature)

- The shop map stays large enough to place your pin, even with larger text or the keyboard open.
- Send a photo of the packed job before dispatch so the client and Operations can see it.
- Searching for your shop during sign-up brings the map into view, even with larger text and the keyboard open.
- Delete account now lives under Danger zone in Your shop details and asks for your password or an emailed code first.
- Job cards show your shop's own price and the size selected from your listing.

## 1.0.168 (New feature)

- Request account deletion from Account and read the Privacy Policy from Account or sign-up.

## 1.0.164 (Fix)

- Shop photos save correctly from your camera or gallery, with a clear way to try again if an upload fails.

## 1.0.160 (New feature)

- Get a notification when a new app version is ready. Tap it to download the update.
- Production time is now set in working days on your open hours, with the date a job started now would be ready.

## 1.0.153 (Fix)

- Job history stays open even when an update has missing details.

## 1.0.148 (New feature)

- Home counts the listings that need work and lists them once. The add-a-listing steps keep Review in view.
- New jobs show your hour to answer, and you can cancel an accepted job or ask the client once for a new deadline.
- Pick what you list from a grid of product types; new listings go to Operations for review before clients see them.
- A late job that is on hold no longer tells you to finish it, and a job you let go no longer shows a late card.

## 1.0.142 (New feature)

- Signing up shows each category's products. You make only what your own shop produces, and never pass a job on.
- A late job now explains its lateness tier and any deduction, and Account lists your late jobs.

## 1.0.137 (New feature)

- Before a listing goes up, a quick check shows that sample photos must have no watermark, logo or shop name.
- Home now says whether clients can be matched with your shop, and lists each missing step with a button to fix it.

## 1.0.126 (New feature)

- See what changed in each update, and take a short tour of jobs, your schedule and your catalogue.
