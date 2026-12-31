import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "../..");

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "__tests__" || entry.name === "node_modules") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sourceFiles(full));
    else if (entry.name.endsWith(".tsx")) out.push(full);
  }
  return out;
}

function relative(file: string): string {
  return path.relative(ROOT, file).split(path.sep).join("/");
}

/** Anything that opens a soft keyboard when it is tapped. */
const OPENS_A_KEYBOARD = /<(TextInput|TextField|PasswordField|NoteField|MoneyField|PercentField)\b/;

/**
 * Somewhere in this file's own tree, the keyboard is accounted for: either the
 * app's keyboard-aware scroll surface or an avoiding view.
 */
const HANDLES_A_KEYBOARD = /<(FormScrollView|KeyboardAvoidingView|OnboardingStep|FlowScreen|LineStep|ListingWizardShell|TemplateFlowShell)\b/;

/**
 * The controls themselves — a text field is not a screen, and cannot know what
 * it will be put inside.
 */
const CONTROLS = "components/controls";

/**
 * The captain's report: "typing covers the field".
 *
 * Fixing the two screens somebody happened to notice is how this comes back, so
 * the rule is enumerated rather than remembered: a file that draws a field it
 * can be typed into either sits in a keyboard-aware surface itself, or is
 * composed into one by a shell it names.
 *
 * `components/ShopLocationPicker` is the deliberate exception and is listed
 * here by name: it is a component rather than a screen, and both screens that
 * use it wrap it in a keyboard-aware scroll surface so its map keeps a usable
 * height while the address field can move into view.
 */
const HANDLED_BY_ITS_CALLERS = [
  "components/previewProducts/Controls.tsx",
  "components/previewProducts/Prices.tsx",
  "components/previewProducts/Preparation.tsx",
  "components/ConversationDetails.tsx",
  "components/PriceTalk.tsx",
  "components/ShopLocationPicker.tsx",
  "components/home/HomePinFields.tsx",
  "components/JobTicketCode.tsx",
  "components/DigitBoxes.tsx",
  "components/SpecGroupEditor.tsx",
  "components/PrepStepEditor.tsx",
  "components/BoardHuntField.tsx",
  "components/JobDocketRail.tsx",
  "components/FormatPlusField.tsx",
  "components/listing/FinishingPrices.tsx",
  "components/listing/RushPrices.tsx",
  "components/listing/TierEditor.tsx",
  "components/listing/ProductionTimeQuestion.tsx",
  "components/listing/ColourPricingField.tsx",
  "components/listing/PagePricingField.tsx",
  "components/listing/SampleOfferField.tsx",
  "components/listing/ExpressField.tsx",
  "components/listing/ExpressPlanPricesField.tsx",
  "components/listing/wizard/AboutStep.tsx",
  "components/listing/wizard/PriceStep.tsx",
  "components/listing/wizard/SpeedStep.tsx",
  "components/listing/wizard/StepsStep.tsx",
  "components/listing/wizard/ArtworkStep.tsx",
  "components/listing/ProductTypeGrid.tsx",
  "components/listing/wizard/PickStep.tsx",
  "components/templates/PriceTable.tsx",
  "components/templates/MoreOptions.tsx",
  "components/addProducts/PriceGrid.tsx",
  "components/paper/PaperPriceGrid.tsx",
  "components/paper/ServicePrices.tsx",
];

/**
 * Components in the list above are exempt from owning a scroll surface, not
 * from the rule. Each one names the screens that compose it, and those screens
 * are checked instead — an exemption nobody checks is a hole.
 */
const CALLER_CHECKS: { component: string; users: RegExp; least: number }[] = [
  // Search replaces the transcript inside the chat's keyboard-aware column.
  // SupportChatConversation-search.test.tsx also checks the rendered ancestry.
  { component: "ConversationDetails", users: /<ConversationDetails\b/, least: 1 },
  { component: "PriceTalk", users: /<PriceTalk\b/, least: 1 },
  // Shop pin from Settings, and the public apply location step.
  { component: "ShopLocationPicker", users: /<ShopLocationPicker\b/, least: 2 },
  // A home printer's private pin: the sign-up pin step and Move my pin.
  { component: "HomePinFields", users: /<HomePinFields\b/, least: 2 },
  // Every step and add-on on one listing is edited inside the listing screen.
  { component: "SpecGroupEditor", users: /<SpecGroupEditor\b/, least: 1 },
  // Only the add form takes typing; the preview draws the read-only row and is
  // deliberately not checked, which is why this matches the button, not the row.
  { component: "AddPrepStepButton", users: /<AddPrepStepButton\b/, least: 1 },
  // The hunt field sits in the board rail, and the rail sits on Catalogues —
  // which is a wall of samples as well as a field, so its scroll surface is the
  // keyboard-aware one rather than a plain ScrollView.
  { component: "BoardRail", users: /<BoardRail\b/, least: 1 },
  // Find-a-job sits in the docket rail, and the rail sits on Jobs.
  { component: "JobDocketRail", users: /<JobDocketRail\b/, least: 1 },
  // Another artwork type on a listing — typed from a plus on the chip row.
  { component: "FormatPlusField", users: /<FormatPlusField\b/, least: 1 },
  { component: "FinishingPrices", users: /<FinishingPrices\b/, least: 1 },
  { component: "RushPrices", users: /<RushPrices\b/, least: 1 },
  // Bulk breaks are edited inside the listing screen, which owns the
  // keyboard-aware surface they are typed into. Faster price tiers sit under
  // More options in the production-time section, which the listing screen and
  // the wizard's Speed step both draw.
  { component: "PriceTierEditor", users: /<PriceTierEditor\b/, least: 1 },
  { component: "SpeedTierEditor", users: /<SpeedTierEditor\b/, least: 1 },
  { component: "ProductionTimeSection", users: /<ProductionTimeSection\b/, least: 2 },
  { component: "AboutStep", users: /<AboutStep\b/, least: 1 },
  { component: "PriceStep", users: /<PriceStep\b/, least: 1 },
  // The colour tier table sits in the page-pricing block, which sits in the
  // wizard's Price step and the listing screen's Price section.
  { component: "ColourPricingField", users: /<ColourPricingField\b/, least: 1 },
  { component: "PagePricingField", users: /<PagePricingField\b/, least: 2 },
  // The sample price is typed in the listing screen's Paid sample section.
  { component: "SampleOfferField", users: /<SampleOfferField\b/, least: 1 },
  // Express plan prices sit in the Express card, which the listing screen and
  // the wizard's Price step both draw.
  { component: "ExpressPlanPricesField", users: /<ExpressPlanPricesField\b/, least: 1 },
  { component: "ExpressField", users: /<ExpressField\b/, least: 2 },
  { component: "SpeedStep", users: /<SpeedStep\b/, least: 1 },
  { component: "StepsStep", users: /<StepsStep\b/, least: 1 },
  { component: "ArtworkStep", users: /<ArtworkStep\b/, least: 1 },
  // The product-type search sits in the Pick step, inside the wizard shell.
  { component: "ProductTypeGrid", users: /<ProductTypeGrid\b/, least: 1 },
  // A GRIDGO product's price table and More options: the add flow's shell and
  // the product page, both keyboard-aware (gridgo-supplier#268).
  { component: "PriceTable", users: /<PriceTable\b/, least: 2 },
  { component: "MoreOptions", users: /<MoreOptions\b/, least: 2 },
  { component: "PickStep", users: /<PickStep\b/, least: 1 },
  // Six-digit boxes: the emailed code (inside JobTicketCode) and the Express counter code.
  { component: "DigitBoxes", users: /<DigitBoxes\b/, least: 2 },
  // Both uses of the paper grid sit inside PaperScreen's keyboard-aware form.
  { component: "PaperPriceGrid", users: /<PaperPriceGrid\b/, least: 1 },
  { component: "PrintPrices", users: /<PrintPrices\b/, least: 1 },
  { component: "ScanPrices", users: /<ScanPrices\b/, least: 1 },
  // The generic Add products price grid sits inside the keyboard-aware Prices screen.
  { component: "PriceGrid", users: /<PriceGrid\b/, least: 1 },
];

/**
 * Screens that draw `DigitBoxes` over their own number pad with
 * `systemKeyboard={false}`: the phone's keyboard never opens, and the PIN
 * hand-over must fit one phone screen with no scrolling (report 83C6494A).
 */
const OWN_NUMBER_PAD = ["components/express/PinHandOver.tsx"];

describe("every field a shop types into sits in a keyboard-aware surface", () => {
  it("wraps each product editor step in the shared keyboard-aware page", () => {
    const source = (file: string) => fs.readFileSync(path.join(ROOT, file), "utf8");
    expect(source("components/previewProducts/Visit.tsx")).toContain("<FormScrollView");
    for (const file of ["components/previewProducts/Editor.tsx", "app/preview-products/pick.tsx", "app/preview-products/copy.tsx"]) {
      expect(source(file)).toContain("<PageShell");
    }
  });
  const files = [
    ...sourceFiles(path.join(ROOT, "app")),
    ...sourceFiles(path.join(ROOT, "components")),
  ];

  const withFields = files.filter((file) => {
    if (relative(file).startsWith(CONTROLS)) return false;
    return OPENS_A_KEYBOARD.test(fs.readFileSync(file, "utf8"));
  });

  it("finds the screens that take typing", () => {
    // Sign-in, the sign-up identity step, four job flows, the closure form and
    // the shop's pin. If this drops, the search above stopped matching.
    expect(withFields.length).toBeGreaterThanOrEqual(8);
  });

  it("leaves none of them to the platform's defaults", () => {
    const unhandled = withFields
      .map(relative)
      .filter((file) => !HANDLED_BY_ITS_CALLERS.includes(file))
      .filter((file) => !HANDLES_A_KEYBOARD.test(fs.readFileSync(path.join(ROOT, file), "utf8")));

    expect(unhandled).toEqual([]);
  });

  it("keeps every exception wrapped by the screens that use it", () => {
    for (const check of CALLER_CHECKS) {
      const users = files.filter((file) => check.users.test(fs.readFileSync(file, "utf8")));

      expect(users.length).toBeGreaterThanOrEqual(check.least);

      for (const file of users) {
        const rel = relative(file);
        if (HANDLED_BY_ITS_CALLERS.includes(rel)) continue;
        const source = fs.readFileSync(file, "utf8");
        if (check.component === "DigitBoxes" && OWN_NUMBER_PAD.includes(rel)) {
          expect({ file: rel, ownPad: /systemKeyboard=\{false\}/.test(source) && /<NumberPad\b/.test(source) }).toEqual({
            file: rel,
            ownPad: true,
          });
          continue;
        }
        expect({ file: rel, handled: HANDLES_A_KEYBOARD.test(source) }).toEqual({
          file: rel,
          handled: true,
        });
      }
    }
  });

  it("has retired React Native's own KeyboardAvoidingView", () => {
    const stragglers = files
      .map(relative)
      .filter((file) => {
        const source = fs.readFileSync(path.join(ROOT, file), "utf8");
        return (
          /KeyboardAvoidingView/.test(source) &&
          !/from "react-native-keyboard-controller"/.test(source)
        );
      });

    // RN's own shifts a container without knowing which field is focused, and
    // does nothing at all on Android. One import, one behaviour.
    expect(stragglers).toEqual([]);
  });
});
