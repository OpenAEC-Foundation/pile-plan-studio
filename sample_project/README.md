# Sample project: compression and tension

The [sample project](sample_project.ifcx) uses the [IFCX project profile 1.0.0](../schemas/ifcpp/README.md). Open it through the project reader to resolve references and preserve exact pile tip levels. The application also reads its built-in pile cost catalogue from this project.

The bundled IFCX sample includes 328 load points, 77 CPTs, its original compression advice and costs, and tension demands from the accompanying `Export RFEM.xlsx`. Thirty-three locations have positive tension demand; the other 295 have known zero tension.

The IFCX foundation advice contains 2,340 compression rows and 2,208 example tension rows. Each example value uses `max(1, round(0.10 * effective compression resistance)) kN` for one CPT, pile size and tip level. For duplicate keys, the last compression row applies. The import log records this calculation. No separate tension file is required.

One base plan uses the application's cheapest valid default assignment, checking compression and imported tension for each effective load-point group. All 303 assigned locations satisfy both checks. The piles are numbered `P001` through `P303` in the application's default spatial order, from top to bottom and left to right within each row. Each IFCX pile name matches its number. Twenty-five previously unresolved source locations remain open and unnumbered. Optimization includes tension and is configured to skip unsolvable locations.

The accompanying spreadsheets are unchanged. Refreshing compression advice does not regenerate the example tension values. The application never applies this formula to other projects.
