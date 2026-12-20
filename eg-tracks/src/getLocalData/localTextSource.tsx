import Papa from "papaparse";

/**
 * @author Daofeng Li
 * this script deal with text file input as track content, using Papa to initialize the content of input file
 */

class TextSource {
  config: any;
  url: string;
  blob: null;
  constructor(config) {
    this.config = config;
    this.url = "";
    this.blob = null;
    if (config.blob) {
      this.blob = config.blob;
    }
    if (config.url) {
      this.url = config.url;
    }
  }

  processTextFile() {
    let config, src;
    if (this.url.length) {
      src = this.url;
      config = {
        download: true,
        skipEmptyLines: "greedy",
        worker: this.config.textConfig.isFileHuge,
      };
    } else if (this.blob) {
      src = this.blob;
      config = {
        skipEmptyLines: "greedy",
        worker: this.config.textConfig.isFileHuge,
      };
    } else {
      console.error("no data source for TextSource, abort...");
    }
    return new Promise((resolve, reject) => {
      Papa.parse(src, {
        config,
        // The partner and RGB fields both contain commas. Never let the
        // delimiter detector treat them as column boundaries.
        ...(this.config.type === "longrangecolor" && { delimiter: "\t" }),
        error: (err, file) => {
          console.error(err, file);
          reject(err);
        },
        complete: (results) => {
          // resolve(JSON.parse(results.data))
          resolve(results);
        },
      });
    });
  }

  init = async () => {
    const textData = await this.processTextFile();

    return textData;
  };
}

export default TextSource;
