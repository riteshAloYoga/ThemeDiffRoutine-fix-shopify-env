# JavaScript File Analyzer

A Node.js tool to fetch a webpage and extract all JavaScript file URLs, grouped by domain.

## Installation

```bash
npm install
```

## Usage

```bash
node index.js [URL]
```

If no URL is provided, it will default to `https://www.example.com`.

### Example

```bash
node index.js https://www.aloyoga.com
```

## Output

The script will:

1. Fetch the specified webpage
2. Extract all `<script src="...">` tags
3. Group JavaScript file URLs by their domain
4. Display the results in the console with:
   - Domain name
   - List of JavaScript file URLs for each domain
   - Summary statistics
5. **Create an Excel file** (`js-files-{hostname}-{date}.xlsx`) with:
   - One sheet per domain
   - Each sheet contains two columns: Domain and JavaScript File URL
   - Column widths are auto-adjusted for readability

## Features

- Handles both absolute and relative URLs
- Groups files by domain
- Shows complete URLs for each JavaScript file
- Provides summary statistics
- **Exports results to Excel file** with one sheet per domain
- Each sheet contains: Domain name and JavaScript file URLs

# JavaScript File Analyzer

A Node.js tool to fetch a webpage and extract all JavaScript file URLs, grouped by domain.

## Installation

```bash
npm install
```

## Usage

```bash
node index.js [URL]
```

If no URL is provided, it will default to `https://www.example.com`.

### Example

```bash
node index.js https://www.aloyoga.com
```

## Output

The script will:

1. Fetch the specified webpage
2. Extract all `<script src="...">` tags
3. Group JavaScript file URLs by their domain
4. Display the results in the console with:
   - Domain name
   - List of JavaScript file URLs for each domain
   - Summary statistics
5. **Create an Excel file** (`js-files-{hostname}-{date}.xlsx`) with:
   - One sheet per domain
   - Each sheet contains two columns: Domain and JavaScript File URL
   - Column widths are auto-adjusted for readability

## Features

- Handles both absolute and relative URLs
- Groups files by domain
- Shows complete URLs for each JavaScript file
- Provides summary statistics
- **Exports results to Excel file** with one sheet per domain
- Each sheet contains: Domain name and JavaScript file URLs
