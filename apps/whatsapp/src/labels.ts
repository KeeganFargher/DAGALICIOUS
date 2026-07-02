// Chat-length field labels, surface-owned. Every slot the app channel can render is
// listed; an unknown slot is a hard error, not a prettified guess.
const LABELS: Readonly<Record<string, string>> = {
  'applicant.idNumber': 'ID number',
  'applicant.fullName': 'Full name',
  'applicant.email': 'Email',
  'applicant.phone': 'Mobile',
  'vehicle.registration': 'Vehicle',
  'vehicle.year': 'Year',
  'vehicle.make': 'Make',
  'vehicle.model': 'Model',
  'vehicle.usage': 'Usage',
  'trailer.count': 'Trailers',
  'vehicle.financed': 'Financed',
  'vehicle.financeHouse': 'Finance house',
  'vehicle.trackingDevice': 'Tracker',
  'vehicle.accessoriesValue': 'Extras value',
  'parking.night': 'Night parking',
  'parking.day': 'Day parking',
  'address.postalCode': 'Postal code',
  'driver.licenceCode': 'Licence',
  'driver.yearsLicensed': 'Years licensed',
  'driver.claimsFiveYears': 'Claims (5y)',
  'driver.convicted': 'Convictions',
  'cover.type': 'Cover',
  'cover.excess': 'Excess',
  'cover.startDate': 'Start date',
};

export function labelFor(slotId: string): string {
  const label = LABELS[slotId];
  if (label === undefined) {
    throw new Error(`whatsapp surface has no label for slot ${slotId}`);
  }
  return label;
}
