export function findMarketplaceContactOwner({ requested, ownerId, currentUserId, users }) {
  if (!requested || !ownerId || String(ownerId) === String(currentUserId || '')) return null;
  return (users || []).find((user) => String(user?._id || '') === String(ownerId)) || null;
}

export function buildMarketplaceVisitNavigation(listing, isFrench) {
  if (!listing || listing.listingType !== 'property' || listing.testOnly) return null;
  const companyId = String(listing.companyId?._id || listing.companyId || '').trim();
  const listingId = String(listing._id || '').trim();
  if (!companyId || !listingId) return null;
  return {
    screen: 'CompanyHome',
    params: {
      screen: 'CreateAppointment',
      params: {
        companyId,
        marketplaceListingId: listingId,
        appointmentTitle: `${isFrench ? 'Visite' : 'Viewing'} : ${listing.title || ''}`,
        appointmentLocation: listing.location || '',
        defaultAppointmentType: 'in_person',
      },
    },
  };
}