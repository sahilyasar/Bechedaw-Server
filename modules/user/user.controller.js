const projection = {
  name: 1, email: 1, image: 1, phone: 1, address: 1, role: 1, sellerStatus: 1,
};

const validators = new Map([
  ["name", value => value.length > 0 && value.length <= 100],
  ["phone", value => !value || /^[+\d][\d ()-]{6,24}$/.test(value)],
  ["address", value => value.length <= 300],
  ["image", value => !value || (value.length <= 2048 && URL.canParse(value)
    && ["http:", "https:"].includes(new URL(value).protocol))],
]);

export function userController(users) {
  function respond(res, user) {
    if (!user) return res.status(404).json({ message: "Profile not found" });
    const { _id, ...fields } = user;
    res.json({ id: _id.toString(), ...fields });
  }

  return {
    async getProfile(req, res) {
      respond(res, await users.findOne({ _id: req.user._id }, { projection }));
    },

    async updateProfile(req, res) {
      const entries = Object.entries(req.body ?? {});
      if (!entries.length) return res.status(400).json({ message: "Provide profile fields" });
      const changes = {};
      for (const [key, value] of entries) {
        if (typeof value !== "string" || !validators.get(key)?.(value.trim())) {
          return res.status(400).json({ message: "Invalid or unsupported profile field", field: key });
        }
        changes[key] = value.trim();
      }
      const updated = await users.findOneAndUpdate(
        { _id: req.user._id },
        { $set: { ...changes, updatedAt: new Date() } },
        { returnDocument: "after", projection },
      );
      respond(res, updated);
    },
  };
}
