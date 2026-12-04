# Feature labels

Feature labels are the text labels drawn on top of an application layer's features, such as link IDs or station references. They are separate from base map labels (town and place names), which are covered in [Base Maps](./Base%20Maps.md).

## Turning labels on for a layer

Add `shouldHaveLabel` to the layer in your page config. Labels use each feature's `name` property and only show once the map is zoomed in past `labelZoomLevel`.

```javascript
{
  name: "Stations",
  type: "tile",
  geometryType: "point",
  // ... other properties ...

  shouldHaveLabel: true,
  labelZoomLevel: 10, // Labels show above this zoom (defaults to 12)
  labelNulls: false, // Set to true to label features with no data too (defaults to false)
}
```

Labels are placed along the line for line layers and next to the feature for everything else.

## Show labels toggle

Every layer with `shouldHaveLabel` gets a "Show labels" checkbox in the Map layer control sidebar, so users can hide labels, for example before taking a screenshot to share.

- Changes apply straight away and stay in place when zooming.
- On side-by-side pages, the setting applies to both maps.
- The zoom level rule still applies when labels are turned on.
- Hiding a layer with the eye icon hides its labels as well. Showing the layer again only brings the labels back if "Show labels" is ticked.
- Setting a layer's opacity to 0 also hides its labels.
- The setting is kept when switching base map, and goes back to the default when moving to another page. It isn't saved across reloads.

Optional properties:

```javascript
{
  shouldHaveLabel: true,
  labelsVisibleByDefault: false, // Start with labels turned off (defaults to true)
  switchableLabels: false, // Hide the "Show labels" checkbox for this layer (defaults to true)
}
```

## How it works

The label layer is a MapLibre symbol layer called `<layer name>-label`, using the same source as the layer. It is created the first time it's needed, once the source has features loaded.

[`syncLabelLayer`](../src/map/layerLabels.js) decides whether the label layer is shown. It is called on zoom, when the "Show labels" setting changes, and when the layer is shown or hidden with the eye icon. Labels show only when all of these are true:

1. the layer isn't hidden
2. "Show labels" is ticked
3. the map is zoomed in past `labelZoomLevel`

The "Show labels" setting is stored on the layer in map state as `labelsVisible` and updated with the `UPDATE_LAYER_LABELS_VISIBLE` action.
