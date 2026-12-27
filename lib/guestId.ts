// ID of the main guest in a booking. Same rules as idProblem in server/src/modules/bookings/booking.validation.js.
export const ID_TYPES = ['Aadhaar', 'Driving licence', 'Passport', 'Voter ID', 'Other government ID']
export const ID_LATER = 'Collect later'
export const cleanId = (type: string, v: string) => (type === 'Aadhaar' ? v.replace(/\D/g, '').slice(0, 12) : v.replace(/[\s-]/g, '').toUpperCase().slice(0, 30))
export const idProblem = (type: string, v: string) => type === ID_LATER ? ''
  : type === 'Aadhaar' ? (!/^\d{12}$/.test(v) ? 'Aadhaar number must have 12 digits' : /^(\d)\1+$/.test(v) ? 'Enter the real Aadhaar number, or choose “Collect later”' : '')
  : !/^[A-Z0-9/]{4,30}$/.test(v) || /^(.)\1+$/.test(v) ? `Enter the number of the ${type === 'Other government ID' ? 'ID' : type}, or choose “Collect later”` : ''
