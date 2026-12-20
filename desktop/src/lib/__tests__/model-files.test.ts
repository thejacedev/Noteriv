import { describe, expect, it } from "vitest";
import { parseEmbed } from "../embed-utils";
import { MODEL_EXTENSIONS, besideModel, countOf, modelFormat, sizeOf } from "../model-files";
import { tabKindOf } from "../tab-kind";

describe("3D files", () => {
  it("are known by their extension, in any case", () => {
    expect(modelFormat("/v/House.GLB")).toBe("gltf");
    expect(modelFormat("C:\\v\\Tower.rbxmx")).toBe("roblox");
    expect(modelFormat("/v/part.stl")).toBe("stl");
    for (const name of ["/v/glb", "/v/.glb", "/v/House.glb.md", "/v.glb/House", "/v/House.blend"]) expect(modelFormat(name), name).toBeNull();
  });

  it("open in a tab of their own, and stay a link where a note embeds them", () => {
    for (const extension of MODEL_EXTENSIONS) {
      expect(tabKindOf(`/v/Model.${extension}`), extension).toBe("model");
      expect(parseEmbed(`Model.${extension}`).kind, extension).toBe("other");
    }
  });
});

describe("the files a model names", () => {
  it("are looked for beside it", () => {
    expect(besideModel("/v/models/House.gltf", "House.bin")).toBe("/v/models/House.bin");
    expect(besideModel("/v/models/House.gltf", "./tex/red%20brick.png")).toBe("/v/models/tex/red brick.png");
    expect(besideModel("/v/models/House.gltf", "../shared/a.png")).toBe("/v/shared/a.png");
    expect(besideModel("/v/models/House.obj", "100%.png")).toBe("/v/models/100%.png");
    expect(besideModel("C:\\v\\models\\House.obj", "tex\\a.png")).toBe("C:\\v\\models\\tex\\a.png");
  });

  it("are looked for by name when the path is that of another computer", () => {
    expect(besideModel("/v/House.mtl", "C:\\Users\\me\\tex\\wood.png")).toBe("/v/wood.png");
    expect(besideModel("/v/House.mtl", "/home/me/wood.png")).toBe("/v/wood.png");
  });

  it("are never fetched from the internet", () => {
    for (const address of ["https://example.com/a.png", "HTTP://example.com/a.png", "//example.com/a.png", "file:///etc/passwd", "data:,x", "", "  ", ".."]) {
      expect(besideModel("/v/House.gltf", address), address).toBeNull();
    }
    expect(besideModel("/v/House.gltf", "a/../../b.png")).toBeNull();
  });
});

describe("what is said about a model", () => {
  it("is short", () => {
    expect(countOf(1, "part")).toBe("1 part");
    expect(countOf(8247, "part")).toBe("8,247 parts");
    expect(countOf(2, "mesh is", "meshes are")).toBe("2 meshes are");
    expect(sizeOf([1850, 87.6123, 0.04567])).toBe("1,850 × 87.6 × 0.0457");
    expect(sizeOf([0, 2, 1e-7])).toBe("0 × 2 × 0.0000001");
  });
});
