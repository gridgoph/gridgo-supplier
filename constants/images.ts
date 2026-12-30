import type { ImageSourcePropType } from "react-native";

import type { OnboardingArt } from "@/data/onboarding";

/**
 * Raster images, required in one place.
 *
 * Screens and components take `images.*` from here — they do not `require`
 * an asset themselves. Metro wants a static `require` of a string literal,
 * so each file is named here, not discovered.
 */
export const images = {
  // Product picker illustrations and stickers. Never uploaded as shop work.
  previewProducts: {
    "w-booth": require("../assets/images/preview-products/w-booth.png"),
    "w-sign": require("../assets/images/preview-products/w-sign.png"),
    "w-model": require("../assets/images/preview-products/w-model.png"),
    "w-banner": require("../assets/images/preview-products/w-banner.png"),
    "w-plans": require("../assets/images/preview-products/w-plans.png"),
    "w-docs": require("../assets/images/preview-products/w-docs.png"),
    "w-shirts": require("../assets/images/preview-products/w-shirts.png"),
    "w-flyers": require("../assets/images/preview-products/w-flyers.png"),
    "w-mug": require("../assets/images/preview-products/w-mug.png"),
    "w-cards": require("../assets/images/preview-products/w-cards.png"),
    "w-tag": require("../assets/images/preview-products/w-tag.png"),
    "w-labels": require("../assets/images/preview-products/w-labels.png"),
    "w-poster": require("../assets/images/preview-products/w-poster.png"),
    "w-brochure": require("../assets/images/preview-products/w-brochure.png"),
    "w-book": require("../assets/images/preview-products/w-book.png"),
    "w-photos": require("../assets/images/preview-products/w-photos.png"),
    "w-bag": require("../assets/images/preview-products/w-bag.png"),
    "w-lanyard": require("../assets/images/preview-products/w-lanyard.png"),
    "w-gift": require("../assets/images/preview-products/w-gift.png"),
    "w-cert": require("../assets/images/preview-products/w-cert.png"),
    "w-trophy": require("../assets/images/preview-products/w-trophy.png"),
    "w-medal": require("../assets/images/preview-products/w-medal.png"),
    "w-box": require("../assets/images/preview-products/w-box.png"),
    "h-check": require("../assets/images/preview-products/h-check.png"),
    "h-services": require("../assets/images/preview-products/h-services.png"),
    "h-coins": require("../assets/images/preview-products/h-coins.png"),
    "h-camera": require("../assets/images/preview-products/h-camera.png"),
    "more": require("../assets/images/preview-products/more.png"),
    "swatches": require("../assets/images/preview-products/swatches.png"),
    "folder": require("../assets/images/preview-products/folder.png"),
    "clock": require("../assets/images/preview-products/clock.png"),
    "photo": require("../assets/images/preview-products/photo.png"),
    "search": require("../assets/images/preview-products/search.png"),
  },
  onboarding: {
    invoices: require("../assets/images/onboarding/invoices.png"),
    checklist: require("../assets/images/onboarding/checklist.png"),
    payment: require("../assets/images/onboarding/payment.png"),
  } satisfies Record<OnboardingArt, number>,
  /**
   * Example print samples for GRIDGO starters. Keyed by starter id. The picker
   * shows this photo, and creating from that starter copies it onto the
   * listing as the first sample.
   */
  starters: {
    lst_tarpaulins_outdoor_banners: require("../assets/images/starters/lst_tarpaulins_outdoor_banners.jpg"),
    lst_flyers: require("../assets/images/starters/lst_flyers.jpg"),
    lst_brochures: require("../assets/images/starters/lst_brochures.jpg"),
    lst_business_cards: require("../assets/images/starters/lst_business_cards.jpg"),
    lst_posters_standees: require("../assets/images/starters/lst_posters_standees.jpg"),
    lst_stickers_packaging_labels: require("../assets/images/starters/lst_stickers_packaging_labels.jpg"),
    lst_custom_apparel: require("../assets/images/starters/lst_custom_apparel.jpg"),
    lst_lanyards_id_accessories: require("../assets/images/starters/lst_lanyards_id_accessories.jpg"),
    lst_drinkware: require("../assets/images/starters/lst_drinkware.jpg"),
    lst_corporate_giveaways: require("../assets/images/starters/lst_corporate_giveaways.jpg"),
    lst_certificates_diplomas: require("../assets/images/starters/lst_certificates_diplomas.jpg"),
    lst_plaques_trophies: require("../assets/images/starters/lst_plaques_trophies.jpg"),
    lst_medals_ribbons: require("../assets/images/starters/lst_medals_ribbons.jpg"),
    lst_three_d_printing_scale_models: require("../assets/images/starters/lst_three_d_printing_scale_models.jpg"),
    lst_blueprint_cad_plotting: require("../assets/images/starters/lst_blueprint_cad_plotting.jpg"),
  } satisfies Record<string, number>,
};

/** The example sample for one GRIDGO starter, if this app shipped one. */
export function starterImage(id: string): ImageSourcePropType | undefined {
  return images.starters[id as keyof typeof images.starters];
}
