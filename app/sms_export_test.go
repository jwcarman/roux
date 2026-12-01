package app

// SMSWith is SMSFromEnv with the number of texts the app defines given, for tests.
var SMSWith = smsFromEnv

// SMSProvider is the provider the module chose.
func SMSProvider(s *SMS) string { return s.provider }

// SMSRegion is where the module reads a number written without +.
func SMSRegion(s *SMS) string {
	if s == nil {
		return ""
	}
	return s.region
}
