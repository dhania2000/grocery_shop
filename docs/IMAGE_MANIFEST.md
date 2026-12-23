# Photos of the product library

Written by `node scripts/product-images.mjs list`. Every line of IMAGE_MANIFEST.json has the code, the place in the app and what the photo must show; the full prompt is `template` with the name put in, followed by `look`.

| | Count |
|---|---|
| Photos needed | 2918 |
| of these, parent products | 781 |
| In the app and checked | 204 |
| Pending | 2714 |

**The pending ones have not been made.** No image generator was available where this was built, and paid generation needs the owner's approval first. Until then the app shows the parent's photo marked "नमूना फोटो", or the first letter marked "फोटो बाकी". A shop's own photo always wins.

A type is listed only when its parent has more than one; sizes of the same thing share one photo.

## Making them

Any image tool will do. Either the owner's own API key with `generate`, or photos from anywhere else, named by code, with `import`. The steps are at the top of `scripts/product-images.mjs`: estimate → generate or import → review → approve or reject → publish → check.

Rough cost at $0.005 to $0.053 a photo (published third-party price lists, December 2026; check the provider's own page before paying): parents only $3 to $31, everything $14 to $144. Rejected ones cost again.

Branded packets are never generated: the shopkeeper photographs the real one.
