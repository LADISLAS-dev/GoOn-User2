function invalidSelection(message) {
  return Object.assign(new Error(message), { status: 400 });
}

function normalizeAppointmentServiceSelections(selections = [], legacySelection = null) {
  const source = Array.isArray(selections) && selections.length
    ? selections
    : legacySelection ? [legacySelection] : [];
  if (!Array.isArray(source) || source.length > 12) {
    throw invalidSelection('Une demande peut contenir au maximum 12 prestations.');
  }

  return source.map((item) => {
    const name = String(item?.name || '').trim().slice(0, 120);
    const quantity = Number(item?.quantity ?? 1);
    const priceValue = item?.price == null || item.price === '' ? null : Number(item.price);
    if (!name) throw invalidSelection('Chaque prestation doit avoir un nom.');
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) {
      throw invalidSelection('La quantité doit être comprise entre 1 et 10.');
    }
    if (priceValue !== null && (!Number.isFinite(priceValue) || priceValue < 0 || priceValue > 1000000)) {
      throw invalidSelection('Le prix d’une prestation est invalide.');
    }
    return {
      serviceId: String(item?.serviceId || item?._id || '').trim().slice(0, 64),
      name,
      quantity,
      categoryId: String(item?.categoryId || '').trim().slice(0, 36),
      category: String(item?.category || item?.categoryLabel || '').trim().slice(0, 36),
      price: priceValue,
      selectedImage: String(item?.selectedImage || item?.image || '').trim().slice(0, 2048),
    };
  });
}

function priceAppointmentServiceSelections(selections, companyServices = [], rentalDays = 1) {
  if (!Array.isArray(selections) || !selections.length) {
    throw invalidSelection('Aucune prestation à payer n’a été sélectionnée.');
  }
  if (!Number.isInteger(rentalDays) || rentalDays < 1 || rentalDays > 365) {
    throw invalidSelection('La durée de location doit être comprise entre 1 et 365 jours.');
  }
  let totalMinor = 0;
  const pricedSelections = selections.map((selection) => {
    const service = companyServices.find((item) => String(item?._id || '') === String(selection.serviceId || ''));
    const price = Number(service?.price);
    const unitPriceMinor = Math.round(price * 100);
    if (!service || !Number.isFinite(price) || price <= 0 || !Number.isSafeInteger(unitPriceMinor) || unitPriceMinor <= 0) {
      throw invalidSelection('Un tarif valide est requis pour chaque prestation payée.');
    }
    const priceUnit = ['day', 'week', 'month'].includes(String(service.priceUnit || '').toLowerCase())
      ? String(service.priceUnit).toLowerCase()
      : 'day';
    const billingUnits = priceUnit === 'week'
      ? Math.ceil(rentalDays / 7)
      : priceUnit === 'month'
        ? Math.ceil(rentalDays / 30)
        : rentalDays;
    const lineTotalMinor = unitPriceMinor * selection.quantity * billingUnits;
    if (!Number.isSafeInteger(lineTotalMinor) || !Number.isSafeInteger(totalMinor + lineTotalMinor)) {
      throw invalidSelection('Le total du rendez-vous est trop élevé.');
    }
    totalMinor += lineTotalMinor;
    const serviceImages = [
      ...(Array.isArray(service.images) ? service.images : []),
      service.image,
    ].map((image) => String(image || '').trim()).filter(Boolean);
    return {
      ...selection,
      name: String(service.name || selection.name).trim().slice(0, 120),
      categoryId: String(service.categoryId || '').trim().slice(0, 36),
      category: String(service.category || '').trim().slice(0, 36),
      price: unitPriceMinor / 100,
      priceUnit,
      selectedImage: serviceImages.includes(selection.selectedImage) ? selection.selectedImage : serviceImages[0] || '',
    };
  });
  return { selections: pricedSelections, totalMinor };
}

function normalizeAppointmentRentalDetails(input) {
  if (!input) return null;
  const pickupAt = new Date(input.pickupAt);
  const returnAt = new Date(input.returnAt);
  if (Number.isNaN(pickupAt.getTime()) || Number.isNaN(returnAt.getTime()) || returnAt <= pickupAt) {
    throw invalidSelection('La date de retour doit être après la prise en charge.');
  }
  const rentalDays = Math.max(1, Math.ceil((returnAt.getTime() - pickupAt.getTime()) / 86400000));
  if (rentalDays > 365) throw invalidSelection('La durée de location ne peut pas dépasser 365 jours.');
  return {
    pickupAt,
    returnAt,
    pickupLocation: String(input.pickupLocation || '').trim().slice(0, 500),
    rentalDays,
  };
}

module.exports = { normalizeAppointmentRentalDetails, normalizeAppointmentServiceSelections, priceAppointmentServiceSelections };