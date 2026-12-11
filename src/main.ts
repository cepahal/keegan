import { Plugin } from "obsidian";

export default class SecondBrainPlugin extends Plugin {
  async onload() {
    console.log("[second-brain] loaded");
  }
}
