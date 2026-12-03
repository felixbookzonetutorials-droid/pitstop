// Pit Stop settings.
// reportForm: where drivers' reports go (the "Pit Stop" Google Form; answers land in its linked Google Sheet).
//   action: https://docs.google.com/forms/d/e/<FORM_ID>/formResponse
//   field:  entry.<NUMBER> of the form's single "Report" question
// If these are emptied, reports wait safely on each phone and are sent once they are filled in again.
window.PITSTOP_CONFIG = {
  reportForm: {
    action: 'https://docs.google.com/forms/d/e/1FAIpQLSdNBFH-UypSKgLfEmriWvdoCs0FVU9aiOYKn4MaEgwOa1S5jw/formResponse',
    field: 'entry.1149258253'
  }
};
