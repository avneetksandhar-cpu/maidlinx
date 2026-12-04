declare module "heic-convert" {
  type HeicConvert = (args: {
    buffer: Buffer | Uint8Array;
    format: "JPEG" | "PNG";
    quality?: number;
  }) => Promise<ArrayBuffer>;

  const convert: HeicConvert;
  export default convert;
}
