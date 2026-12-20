package character

// ModKeys lists the keys of every modifier on the character (test-only accessor).
func (c *CharWrapper) ModKeys() []string {
	keys := make([]string, 0, len(c.mods))
	for _, m := range c.mods {
		keys = append(keys, m.Key())
	}
	return keys
}
