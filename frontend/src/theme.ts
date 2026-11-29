/**
 * The one theme of the interface. Every colour, size and default of a
 * component is decided here; a screen names a token of the theme ("red",
 * "md", "dimmed") and never a colour or a pixel value of its own.
 */
import {
  Alert,
  Badge,
  Button,
  createTheme,
  Paper,
  SegmentedControl,
  Table,
} from '@mantine/core'

/** The theme handed to `MantineProvider`. */
export const theme = createTheme({
  primaryColor: 'blue',
  defaultRadius: 'md',
  // System fonts only: nothing is loaded from another host.
  fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
  headings: {
    sizes: {
      h1: { fontSize: '1.75rem', lineHeight: '1.25' },
      h2: { fontSize: '1.25rem', lineHeight: '1.35' },
      h3: { fontSize: '1.05rem', lineHeight: '1.4' },
    },
  },
  other: {
    /** The widest the page grows, as a size of `Container`. */
    pageSize: 'lg',
  },
  components: {
    Paper: Paper.extend({
      defaultProps: { withBorder: true, p: 'lg', radius: 'md' },
    }),
    Button: Button.extend({ defaultProps: { size: 'sm' } }),
    Badge: Badge.extend({ defaultProps: { variant: 'light', radius: 'sm' } }),
    Alert: Alert.extend({ defaultProps: { variant: 'light' } }),
    SegmentedControl: SegmentedControl.extend({
      defaultProps: { size: 'sm' },
    }),
    Table: Table.extend({
      defaultProps: {
        verticalSpacing: 'xs',
        striped: true,
        captionSide: 'top',
      },
    }),
  },
})
