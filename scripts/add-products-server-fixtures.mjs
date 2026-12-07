// The Add products fixtures, as gridgo-api itself answers (review of #361): every GET and POST the
// reconciliation, stale and promise tests read comes from the server's own routes and projections,
// run in memory on its test fixture. No database, no network.
//
//   git -C <gridgo-api> archive origin/dev | tar -x -C <scratch>   (and link its node_modules)
//   node scripts/add-products-server-fixtures.mjs <scratch> lib/__fixtures__/addProductsServer.json <gridgo-api sha>
import fs from "node:fs";
const API = process.argv[2];
const OUT = process.argv[3];
const SHA = process.argv[4] || "unknown";
const { fixture, actors, audit, AT } = await import(`${API}/tests/fixtures/reschedule.js`);
const { defaultAcceptedFileFormats } = await import(`${API}/src/reference-data.js`);
const { defaultProductTemplates } = await import(`${API}/src/product-template-data.js`);
const { defaultTaxonomy } = await import(`${API}/src/taxonomy.js`);
const { routeSupplierCatalog } = await import(`${API}/src/catalog-routes.js`);
const { routeProductTemplates } = await import(`${API}/src/product-templates.js`);
const { routeAddProducts } = await import(`${API}/src/add-products.js`);
const { routeAddProductsGoLive } = await import(`${API}/src/add-products-golive.js`);
const { defaultAddProductsServices, defaultCategoryAddProducts } = await import(`${API}/src/add-products.js`);

function setup({ planLines = [{ id: "service_plans", state: undefined }] } = {}) {
  const s = fixture();
  s.taxonomy = defaultTaxonomy();
  for (const c of s.taxonomy.categories) Object.assign(c, defaultCategoryAddProducts()[c.code]);
  s.acceptedFileFormats = defaultAcceptedFileFormats();
  s.productTemplates = defaultProductTemplates();
  s.addProductsServices = defaultAddProductsServices();
  s.productSetupRequests = [];
  s.settings.addProducts = { enabled: true, autoApprove: true };
  const base = s.supplierServices.find((x) => x.id === "service_supplier");
  s.supplierServices.push({ ...structuredClone(base), id: "service_docs", categoryCode: "document_publication" });
  s.supplierServiceFileFormats.push({ supplierServiceId: "service_docs", formatCode: "pdf" });
  for (const line of planLines) {
    s.supplierServices.push({ ...structuredClone(base), id: line.id, categoryCode: "specialized_prototyping", ...(line.state ? { state: line.state } : {}) });
    s.supplierServiceFileFormats.push({ supplierServiceId: line.id, formatCode: "pdf" });
  }
  return s;
}
let n = 0;
async function call(s, method, path, body = {}) {
  const args = { store: s, user: actors.supplier, req: { method, headers: {} }, url: new URL(path, "http://api.test"),
    readBody: async () => structuredClone(body), id: (p) => `${p}_g${++n}`, now: () => AT, audit };
  try {
    for (const route of [routeAddProductsGoLive, routeAddProducts, routeProductTemplates, routeSupplierCatalog]) {
      const r = await route(args);
      if (r) return { status: r.status, body: structuredClone(r.body) };
    }
    return { status: 404, body: null };
  } catch (e) {
    return { status: e.status, body: { error: e.code, message: e.message, ...e.details } };
  }
}
const ok = (r) => { if (r.status !== 200) throw new Error(JSON.stringify(r)); return r.body; };
const docs = (extra = {}) => ({ addProductsServiceId: "ap_document_printing", readyTime: 15, prices: [{ optionKey: "bw.a4", priceMinor: 300 }, { optionKey: "full.a4", priceMinor: 1500 }], ...extra });
const plans = (readyTime, extra = {}) => ({ addProductsServiceId: "ap_plans", readyTime, prices: [{ optionKey: "whiteprint_bw.a0", priceMinor: 2000 }], ...extra });
const lineVersions = (s) => Object.fromEntries(s.supplierServices.filter((x) => x.supplierId === "supplier").map((x) => [x.id, x.version || 1]));
const itemOf = (save, i = 0) => save.items[i].item;

const out = { source: `gridgo-api ${SHA}, in memory (tests/fixtures/reschedule.js); scripts/add-products-server-fixtures.mjs` };

{ // A new listing, Same for all.
  const s = setup();
  const before = { addProducts: ok(await call(s, "GET", "/me/add-products")), lines: ok(await call(s, "GET", "/me/supplier-services")) };
  const body = { acceptedFormats: { formatCodes: ["pdf", "docx", "canva_link"], expectedVersions: lineVersions(s) }, services: [docs({ files: { mode: "same_for_all" } })] };
  const save = ok(await call(s, "POST", "/me/add-products/save", body));
  out.newListing = { before, body, save,
    after: { addProducts: ok(await call(s, "GET", "/me/add-products")), lines: ok(await call(s, "GET", "/me/supplier-services")), table: ok(await call(s, "GET", `/me/template-products/${itemOf(save).id}`)) } };
}
{ // An existing Plans listing, Just this: PDF only, then PDF + WebP.
  const s = setup();
  const first = ok(await call(s, "POST", "/me/add-products/save", { services: [plans(60, { files: { mode: "just_this", formatCodes: ["pdf"] } })] }));
  const id = itemOf(first).id;
  const before = { addProducts: ok(await call(s, "GET", "/me/add-products")), lines: ok(await call(s, "GET", "/me/supplier-services")), table: ok(await call(s, "GET", `/me/template-products/${id}`)) };
  const body = { services: [plans(60, { expectedVersion: before.table.item.version, prices: [{ optionKey: "whiteprint_bw.a0", priceMinor: 2200 }], files: { mode: "just_this", formatCodes: ["pdf", "webp"] } })] };
  const save = ok(await call(s, "POST", "/me/add-products/save", body));
  out.justThisUpdate = { before, body, save,
    after: { addProducts: ok(await call(s, "GET", "/me/add-products")), lines: ok(await call(s, "GET", "/me/supplier-services")), table: ok(await call(s, "GET", `/me/template-products/${id}`)) } };
}
{ // A Same day Plans listing, then the bulk ready-time route to exactly two hours.
  const s = setup();
  const first = ok(await call(s, "POST", "/me/add-products/save", { services: [plans("same_day")] }));
  const id = itemOf(first).id;
  out.sameDay = { addProducts: ok(await call(s, "GET", "/me/add-products")), lines: ok(await call(s, "GET", "/me/supplier-services")), table: ok(await call(s, "GET", `/me/template-products/${id}`)) };
  const expectedVersions = Object.fromEntries(s.catalogItems.filter((i) => i.supplierId === "supplier").map((i) => [i.id, i.version]));
  const bulk = await call(s, "POST", "/me/catalog-items/production-time", { productionTime: { mode: "same_day", hours: 2 }, expectedVersions });
  out.bulkTwoHours = { bulkStatus: bulk.status, bulkError: bulk.body?.error ?? null,
    addProducts: ok(await call(s, "GET", "/me/add-products")), table: ok(await call(s, "GET", `/me/template-products/${id}`)) };
}
{ // A one-hour Plans listing, then the bulk ready-time route to 90 minutes: a time the chips cannot show.
  const s = setup();
  const first = ok(await call(s, "POST", "/me/add-products/save", { services: [plans(60)] }));
  const id = itemOf(first).id;
  const expectedVersions = Object.fromEntries(s.catalogItems.filter((i) => i.supplierId === "supplier").map((i) => [i.id, i.version]));
  const bulk = await call(s, "POST", "/me/catalog-items/production-time", { productionTime: { mode: "same_day", hours: 1.5 }, expectedVersions });
  out.bulkNinetyMinutes = { bulkStatus: bulk.status, bulkError: bulk.body?.error ?? null,
    addProducts: ok(await call(s, "GET", "/me/add-products")), table: ok(await call(s, "GET", `/me/template-products/${id}`)) };
}
{ // Two Plans lines, neither live.
  const s = setup({ planLines: [{ id: "service_plans", state: "draft" }, { id: "service_plans_2", state: "suspended" }] });
  out.twoNonLiveLines = { addProducts: ok(await call(s, "GET", "/me/add-products")), lines: ok(await call(s, "GET", "/me/supplier-services")) };
}
{ // A link-only Plans listing (Just this: Canva).
  const s = setup();
  const save = ok(await call(s, "POST", "/me/add-products/save", { services: [plans(60, { files: { mode: "just_this", formatCodes: ["canva_link"] } })] }));
  out.linkOnly = { save, addProducts: ok(await call(s, "GET", "/me/add-products")), lines: ok(await call(s, "GET", "/me/supplier-services")), table: ok(await call(s, "GET", `/me/template-products/${itemOf(save).id}`)) };
}
// Every GET /me/add-products is the same catalogue but for a few records: keep it once, and per
// read only the records (services, categories) that differ from it, exactly as GRIDGO sent them.
const base = out.newListing.before.addProducts;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function shrink(node) {
  if (!node || typeof node !== "object") return;
  for (const [key, value] of Object.entries(node)) {
    if (key === "addProducts" && value !== base && value?.services) {
      node[key] = {
        changed: {
          services: value.services.filter((row) => !same(row, base.services.find((b) => b.id === row.id))),
          categories: value.categories.filter((row) => !same(row, base.categories.find((b) => b.code === row.code))),
        },
      };
    } else shrink(value);
  }
}
for (const [name, scenario] of Object.entries(out)) if (name !== "source") shrink(scenario);
const { newListing } = out;
out.catalogue = base;
newListing.before.addProducts = { changed: { services: [], categories: [] } };
fs.writeFileSync(OUT, JSON.stringify(out) + "\n");
console.log("written", OUT);
