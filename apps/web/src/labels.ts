// Field-level micro-copy is surface-owned presentation (binding copy covers the screen
// prompt; individual fields inside a composite are this surface's concern). Every slot the
// web channel can render is listed; an unknown slot is a hard error, not a prettified guess.
const LABELS: Readonly<Record<string, string>> = {
  'applicant.idNumber': 'SA ID number',
  'applicant.fullName': 'Full name',
  'applicant.email': 'Email address',
  'applicant.phone': 'Mobile number',
  'vehicle.registration': 'Vehicle',
  'vehicle.year': 'Year',
  'vehicle.make': 'Make',
  'vehicle.model': 'Model',
  'vehicle.usage': 'Usage',
  'trailer.count': 'Trailers',
  'vehicle.financed': 'Financed',
  'vehicle.financeHouse': 'Finance house',
  'vehicle.trackingDevice': 'Tracking device',
  'vehicle.accessoriesValue': 'Aftermarket extras (R)',
  'parking.night': 'Overnight parking',
  'parking.day': 'Daytime parking',
  'address.postalCode': 'Postal code',
  'driver.licenceCode': 'Licence code',
  'driver.yearsLicensed': 'Years licensed',
  'driver.claimsFiveYears': 'Claims in last 5 years',
  'driver.convicted': 'Driving convictions',
  'cover.type': 'Cover type',
  'cover.excess': 'Excess',
  'cover.startDate': 'Cover start date',
};

export function labelFor(slotId: string): string {
  const label = LABELS[slotId];
  if (label === undefined) {
    throw new Error(`web surface has no label for slot ${slotId}`);
  }
  return label;
}
