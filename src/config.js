export const ROOT_FOLDER = 'Ads_Exporter';
export const AD_URL_REGEX = /\/ad\/([a-z0-9_-]+)\/(\d+)(?:[/?#]|$)/i;
export const LEGACY_AD_REGEX = /\/([a-z0-9_-]+)\/(\d+)\.htm(?:[/?#]|$)/i;
export const VINTED_ITEM_REGEX = /\/items\/(\d+)(?:-[^/?#]*)?(?:[/?#]|$)/i;

export const MAX_IMG_DIM = 1280;
export const JPEG_QUALITY = 0.82;
export const IMG_CONCURRENCY = 3;

export const IGNORED_ATTR_KEYS = new Set([
  'activity_sector',
  'recent_used_vehicle',
  'has_visibility_option',
  'store_logo',
  'store_name',
  'online_store_id',
  'is_import',
  'argus_object_id',
  'licence_plate_available',
  'vehicle_history_report_status',
  'rating_score',
  'rating_count',
  'custom_ref',
  'old_price',
  'car_price_min',
  'car_price_max',
  'car_price_positioning',
  'vehicle_history_report_public_url',
  'virtual_tour',
  'ad_warranty_type',
  'vehicle_available_payment_methods',
  'vehicle_is_eligible_p2p'
]);