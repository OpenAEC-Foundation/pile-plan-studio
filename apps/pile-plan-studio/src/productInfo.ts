export const PRODUCT_INFO = Object.freeze({
  name: "Open Pile Plan Studio",
  version: __APP_VERSION__,
  status: __APP_RELEASE_STATUS__,
  ifcxSchema: __IFCX_SCHEMA_VERSION__,
  organization: "OpenAEC Foundation",
  license: "LGPL-3.0-or-later",
});

export const IS_ALPHA_RELEASE = PRODUCT_INFO.status === "Alpha";
