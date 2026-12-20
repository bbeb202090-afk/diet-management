# Third-party notices

## PrimeVue Sakai Vue

The dashboard layout in `src/App.vue` and `src/style.css` (stat-card structure,
spacing scale and responsive grid patterns) is adapted from Sakai Vue:

- Repository: https://github.com/primefaces/sakai-vue
- Reference files: `src/views/Dashboard.vue`, `src/components/dashboard/StatsWidget.vue`
- Copyright (c) 2018-2022 PrimeTek

The template was not vendored wholesale: only the card/stat/grid patterns used
by the 饮食记录 page were adapted to the project's plain Vue 3 + TypeScript +
Vite setup, existing green palette and Chinese copy. Demo pages, charts,
marketplace samples, router and sidebar layout were intentionally not included.

```text
The MIT License (MIT)

Copyright (c) 2018-2022 PrimeTek

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```
