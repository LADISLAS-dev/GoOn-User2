export function getRestaurantMenuImageSuggestions(menuSuggestions = [], services = []) {
  const serviceImages = (Array.isArray(services) ? services : [])
    .filter((service) => service?.imageSource === 'owner')
    .map((service) => String(service?.imageUrl || service?.image || '').trim())
    .filter(Boolean);

  return (Array.isArray(menuSuggestions) ? menuSuggestions : []).map((suggestion, index) => ({
    ...suggestion,
    imageUrl: serviceImages[index] || suggestion?.imageUrl || '',
  }));
}